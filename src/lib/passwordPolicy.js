// The password rules, shown as a checklist while the user types. They mirror PASSWORD_POLICY in
// src/server/auth/users.js, which checks again on every password set.
export const PASSWORD_POLICY = { min_length: 8, max_length: 128, require_letter: true, require_digit: true };

export function passwordRules(password, policy = PASSWORD_POLICY) {
  const value = String(password || "");
  const rules = [{ code: "min_length", label: `At least ${policy.min_length} characters`, met: [...value].length >= policy.min_length }];
  if ([...value].length > policy.max_length) {
    rules.push({ code: "max_length", label: `At most ${policy.max_length} characters`, met: false, exceeded: true });
  }
  if (policy.require_letter) rules.push({ code: "letter", label: "A letter", met: /\p{L}/u.test(value) });
  if (policy.require_digit) rules.push({ code: "digit", label: "A number (0-9)", met: /[0-9]/.test(value) });
  return rules;
}

export const UNMET_POLICY_MESSAGE = "Your password doesn't meet the requirements below.";
