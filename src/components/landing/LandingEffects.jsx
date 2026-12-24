"use client";

import { useEffect, useRef } from "react";

// All landing-page motion in one small client component, so the page itself stays a server component.
// It drives elements by data attributes:
//   data-reveal="up|left|right|zoom|line"  fades/slides in when scrolled into view (optional data-delay ms)
//   data-count="9"                           counts up from 0 when visible (optional data-suffix)
//   data-parallax                            tilts its children with the pointer (desktop)
//   data-spotlight                           a soft glow follows the pointer across its [data-spot] cards
// Hidden-until-revealed styling only applies when scripting is on (CSS @media (scripting: enabled)),
// so nothing is lost without JavaScript. With prefers-reduced-motion everything shows at once.
export default function LandingEffects() {
  const bar = useRef(null);

  useEffect(() => {
    const root = document.documentElement;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cleanups = [];

    // Safety net for fast scrolling and jumps to #anchors: anything in view, or already scrolled
    // past, is revealed even if the observer missed it. (Assigned once reveal() exists.)
    let sweep = () => {};

    // Scroll progress bar.
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const max = root.scrollHeight - window.innerHeight;
        if (bar.current) bar.current.style.transform = `scaleX(${max > 0 ? window.scrollY / max : 0})`;
        sweep();
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    cleanups.push(() => window.removeEventListener("scroll", onScroll));

    // Reveal on scroll.
    // Once revealed, the element hands its transform and transition back to its own styles
    // (hover effects), so the reveal delay never slows them down.
    const reveal = (el) => {
      const delay = Number(el.dataset.delay || 0);
      el.style.transitionDelay = `${delay}ms`;
      el.classList.add("is-in");
      const done = setTimeout(() => {
        el.style.transitionDelay = "";
        el.classList.add("is-done");
      }, delay + 1700);
      cleanups.push(() => clearTimeout(done));
    };
    const targets = document.querySelectorAll("[data-reveal]");
    if (reduced) {
      targets.forEach((el) => el.classList.add("is-in", "is-done"));
    } else {
      // A "line" starts at zero width, which never intersects anything: watch its parent instead.
      const watched = new Map();
      targets.forEach((el) => {
        const key = el.dataset.reveal === "line" ? el.parentElement : el;
        watched.set(key, [...(watched.get(key) || []), el]);
      });
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) {
              (watched.get(e.target) || []).forEach(reveal);
              io.unobserve(e.target);
            }
          }
        },
        { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
      );
      watched.forEach((_, key) => io.observe(key));
      sweep = () => {
        const limit = window.innerHeight * 0.95;
        watched.forEach((els, key) => {
          if (els.every((el) => el.classList.contains("is-in"))) return;
          const r = key.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) return; // hidden at this screen size
          if (r.top < limit) {
            els.forEach((el) => el.classList.contains("is-in") || reveal(el));
            io.unobserve(key);
          }
        });
      };
      sweep();
      cleanups.push(() => io.disconnect());
    }

    // Count-up numbers.
    const counters = document.querySelectorAll("[data-count]");
    const countIo = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          countIo.unobserve(e.target);
          const el = e.target;
          const end = Number(el.dataset.count);
          const suffix = el.dataset.suffix || "";
          if (reduced) {
            el.textContent = `${end}${suffix}`;
            continue;
          }
          const start = performance.now();
          const duration = 1600;
          const tick = (now) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - t, 4);
            el.textContent = `${Math.round(end * eased)}${suffix}`;
            if (t < 1) requestAnimationFrame(tick);
          };
          el.textContent = `0${suffix}`;
          requestAnimationFrame(tick);
        }
      },
      { threshold: 0.6 },
    );
    counters.forEach((el) => countIo.observe(el));
    cleanups.push(() => countIo.disconnect());

    if (!reduced && window.matchMedia("(pointer: fine)").matches) {
      // Pointer parallax on the hero collage.
      document.querySelectorAll("[data-parallax]").forEach((box) => {
        let frame = 0;
        const move = (ev) => {
          const r = box.getBoundingClientRect();
          const x = (ev.clientX - r.left) / r.width - 0.5;
          const y = (ev.clientY - r.top) / r.height - 0.5;
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            box.style.setProperty("--px", x.toFixed(3));
            box.style.setProperty("--py", y.toFixed(3));
          });
        };
        const leave = () => {
          box.style.setProperty("--px", "0");
          box.style.setProperty("--py", "0");
        };
        const area = box.closest("section") || box;
        area.addEventListener("pointermove", move);
        area.addEventListener("pointerleave", leave);
        cleanups.push(() => {
          area.removeEventListener("pointermove", move);
          area.removeEventListener("pointerleave", leave);
        });
      });

      // Spotlight glow on cards.
      document.querySelectorAll("[data-spotlight]").forEach((grid) => {
        const move = (ev) => {
          const card = ev.target.closest("[data-spot]");
          if (!card) return;
          const r = card.getBoundingClientRect();
          card.style.setProperty("--sx", `${ev.clientX - r.left}px`);
          card.style.setProperty("--sy", `${ev.clientY - r.top}px`);
        };
        grid.addEventListener("pointermove", move);
        cleanups.push(() => grid.removeEventListener("pointermove", move));
      });
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px]" aria-hidden="true">
      <div ref={bar} className="h-full origin-left scale-x-0 bg-gradient-to-r from-[#3bbf9f] via-[#7fe0c9] to-[#f3c97a]" />
    </div>
  );
}
