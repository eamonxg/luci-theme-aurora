/** @type {import("stylelint").Config} */
export default {
  extends: ["stylelint-config-recess-order"],
  rules: {
    // Strictly ban all Tailwind CSS directives and internal --tw-* properties
    "at-rule-disallowed-list": [
      ["tailwind", "apply", "theme", "source", "utility", "variant", "custom-variant"],
      {
        message:
          "Tailwind CSS directives are forbidden in eamonxg/openwrt-aurora; use native CSS + @custom-media.",
      },
    ],
    "custom-property-pattern": [
      "^(?!tw-)(?:_[a-z]{2}-[a-z0-9-]+|[a-z][a-z0-9-]*)$",
      {
        message:
          "Use kebab-case public tokens (--foo-bar) or theme-scoped private tokens (--_au-* / --_sh-*); --tw-* is forbidden.",
      },
    ],
    // Ban transition: all (forces expensive style/paint checks on every property)
    "declaration-property-value-disallowed-list": {
      transition: ["/^all\\b/i"],
      "transition-property": ["/^all$/i"],
    },
    // Allow modern CSS features
    "at-rule-no-unknown": [
      true,
      {
        ignoreAtRules: ["custom-media"],
      },
    ],
    "import-notation": null,
    "no-descending-specificity": null,
  },
};
