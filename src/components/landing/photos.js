// Landing-page photography: free-licence photos from Unsplash (unsplash.com/license),
// served through next/image (allowed host in next.config.mjs). Swap an entry to change a photo.
const unsplash = (id) => `https://images.unsplash.com/${id}?auto=format&fit=crop&q=80`;

export const PHOTOS = {
  hero: {
    src: unsplash("photo-1643297654416-05795d62e39c"),
    alt: "A smiling doctor in a white coat holding a stethoscope",
  },
  surgeon: {
    src: unsplash("photo-1769072610024-5b8a50f05c73"),
    alt: "A surgeon in blue scrubs smiling in an operating theatre",
  },
  team: {
    src: unsplash("photo-1666886573440-16ac24f89e31"),
    alt: "A doctor and a nurse reviewing a patient record on a tablet",
  },
  lab: {
    src: unsplash("photo-1579165466949-3180a3d056d5"),
    alt: "A laboratory scientist using a pipette",
  },
  pharmacy: {
    src: unsplash("photo-1576091358783-a212ec293ff3"),
    alt: "A pharmacist explaining a prescription to a patient",
  },
  nurse: {
    src: unsplash("photo-1691139601099-932c01ec198b"),
    alt: "A nurse in scrubs caring for a patient",
  },
  child: {
    src: unsplash("photo-1536064479547-7ee40b74b807"),
    alt: "A doctor at her desk speaking with a young patient",
  },
  ward: {
    src: unsplash("photo-1778151270902-cb0ca572f2ee"),
    alt: "A clean, modern hospital room with an adjustable bed",
  },
};
