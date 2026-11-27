---
name: MoneyRecord
description: Calm, precise native Android UI for personal money tracking.
colors:
  primary: "#1F7A5A"
  primary-dark: "#2A9D72"
  primary-soft: "#E3F2EC"
  primary-soft-dark: "#183B2F"
  bg: "#F5F7F6"
  bg-dark: "#0E1412"
  card: "#FFFFFF"
  card-dark: "#18201D"
  text: "#16211D"
  text-dark: "#E6EDEA"
  sub: "#5E6B66"
  sub-dark: "#A0ADA8"
  faint: "#9AA5A0"
  faint-dark: "#6C7975"
  muted: "#7D8A85"
  muted-dark: "#7C8984"
  line: "#E3E8E6"
  line-dark: "#29332F"
  income: "#1F8A4C"
  income-dark: "#4CC38A"
  expense: "#C2412D"
  expense-dark: "#F07A63"
  transfer: "#3E7CB1"
  transfer-dark: "#71A9DD"
  danger: "#C2412D"
  danger-dark: "#F07A63"
  danger-soft: "#FBEAE7"
  danger-soft-dark: "#3B211C"
  warn: "#D98A00"
  warn-dark: "#E8A33A"
  warn-soft: "#FFF4DE"
  warn-soft-dark: "#3A2E15"
  warn-text: "#8A5A00"
  warn-text-dark: "#F2C46B"
  pressed: "#F0F3F2"
  pressed-dark: "#222C28"
  key-bg: "#F3F6F5"
  key-bg-dark: "#1F2825"
  key-pressed: "#DCEBE5"
  key-pressed-dark: "#24493B"
  segment: "#E8EDEB"
  segment-dark: "#232D29"
  toast-bg: "#16211D"
  toast-bg-dark: "#2C3934"
  backdrop: "#00000066"
  backdrop-dark: "#000000AA"
typography:
  label: {fontSize: "12px", fontWeight: 800, letterSpacing: "0.6px"}
  caption: {fontSize: "12px"}
  body: {fontSize: "14px"}
  body-strong: {fontSize: "14px", fontWeight: 700}
  title: {fontSize: "17px", fontWeight: 800}
  amount: {fontSize: "22px", fontWeight: 800}
rounded:
  sm: "8px"
  md: "12px"
  lg: "18px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  card: {backgroundColor: "{colors.card}", rounded: "{rounded.lg}", padding: "{spacing.lg}"}
  card-dark: {backgroundColor: "{colors.card-dark}", rounded: "{rounded.lg}", padding: "{spacing.lg}"}
  input: {backgroundColor: "{colors.card}", textColor: "{colors.text}", rounded: "{rounded.md}"}
  input-dark: {backgroundColor: "{colors.card-dark}", textColor: "{colors.text-dark}", rounded: "{rounded.md}"}
---

# Design System: MoneyRecord

## Overview

Keep the interface calm and precise. Group information by task, give amounts and status clear priority, and use short labels and direct feedback. This document describes the current system in `src/ui/theme.ts` and the standards for the refinement pass. Some screens still use older local styles.

## Colors

Use the active light or dark palette through the semantic tokens in `theme.ts`. The `-dark` entries above describe the dark values of the same runtime tokens.

| Role | Application |
|---|---|
| `bg`, `card`, `line` | Screen background, raised groups, dividers and hairline borders |
| `text`, `sub` | Primary content and readable supporting labels |
| `faint`, `muted` | Decorative details and secondary visual marks. Confirm contrast before using either for an essential icon. |
| `primary`, `primarySoft` | Main actions, selection and related surfaces |
| `income`, `expense`, `transfer` | Money direction, supported by a sign or transaction type |
| `danger`, `warnText` | Error and warning text, paired with the corresponding surface where applicable |
| `pressed`, `keyBg`, `keyPressed`, `segment` | Interactive feedback and control surfaces |

Use the existing categorical palette for charts. Pair slices with text labels so users can read the categories independently of color.

Target ≥4.5:1 for text and ≥3:1 for essential icons against the adjacent surface. Source values on light `card` give 4.38:1 for income, 4.45:1 for transfer, and 2.54:1 for faint. White on dark `primary` gives 3.41:1. These pairings need attention where used for text. The figures are calculated from token values.

## Typography

Use the Android system font and let text respond to system font scaling. The frontmatter uses CSS units for interchange. Native text uses the numeric React Native scale values, which Android scales with font settings. Map headlines and content to `title`, `body`, and `bodyStrong`. Use `label` for short section labels, `caption` for supporting context, and `amount` for prominent financial values.

Use tabular numerals for money. Apply single-line shrink-to-fit to dedicated amount displays, preserve the currency and sign, and check the result with large values at font scales 1.0 and 1.3. Use the shared privacy mask wherever an amount is displayed.

## Layout

Use the shared spacing scale for screen gutters, group separation, and card padding. Keep scroll content clear of the bottom navigation and keyboard. Give interactive elements a 48 × 48 dp minimum target, including icon-only controls. Give those controls accessible names that identify their action and distinguish them from adjacent controls.

## Elevation & Depth

Separate cards from the screen background with the themed surface and hairline border. Use the pressed surface or the existing press feedback to indicate interaction.

## Shapes

Use `radius.sm` for compact controls, `radius.md` for buttons and fields, and `radius.lg` for cards. Keep existing chip and round icon shapes where they identify a control type.

## Components

- Use the shared Button, Field, Card, ListRow, Chip and Money components where they suit the task. Use the tab bar and Android Back behavior for navigation.
- Show a loading state during retrieval, an empty state that directs the user to the next action, and an error state with a retry when recovery is available.
- Keep income and expense formatting consistent across summaries and lists. Identify transfers by type and respect amount masking in all modes.

## Do's and Don'ts

- Use theme tokens for colors, typography, spacing and radii in screen refinements.
- Verify the four font-scale and theme combinations on the Android emulator. Also verify the amount-hidden state where financial values are shown.
- Keep icon-only controls accessible and pair status colors with text or signs.
