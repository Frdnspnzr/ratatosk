import {
  ActionIcon,
  alpha,
  Button,
  Card,
  type CSSVariablesResolver,
  colorsTuple,
  createTheme,
  Input,
  type MantineColorsTuple,
  Paper,
} from "@mantine/core";
import classes from "./theme.module.css";

/** The accent (docs/design.md): the selected thing and the primary action, nothing else. */
const iris: MantineColorsTuple = [
  "#f1eeff",
  "#ded6ff",
  "#c5b8fd",
  "#ab99fa",
  "#9c87f8",
  "#8f78f5",
  "#7a62e0",
  "#6550bf",
  "#4a3a92",
  "#2a2350",
];

/** Mantine's dark scale carries every surface, border and text color of the app. */
const dark: MantineColorsTuple = [
  "#ecebf6", // text
  "#c4bee2",
  "#9994b5", // dimmed text
  "#40386b", // strong border
  "#272242", // border
  "#1b1732", // raised surface, hover
  "#15122a", // card
  "#0d0b18", // page
  "#100e1e", // sidebar
  "#08070f",
];

/** Status and the outcome of an action, never decoration. */
const STATUS_COLORS = {
  ok: "#4cc38a",
  warning: "#e5b84b",
  down: "#ef6a6a",
  affected: "#d99a78",
  unknown: "#8d89a3",
};

export const theme = createTheme({
  primaryColor: "iris",
  primaryShade: 6, // white text on it has a contrast of 4.5:1
  autoContrast: true,
  colors: {
    iris,
    dark,
    ok: colorsTuple(STATUS_COLORS.ok),
    warning: colorsTuple(STATUS_COLORS.warning),
    down: colorsTuple(STATUS_COLORS.down),
    affected: colorsTuple(STATUS_COLORS.affected),
    unknown: colorsTuple(STATUS_COLORS.unknown),
  },
  defaultRadius: "md",
  radius: { xs: "4px", sm: "7px", md: "10px", lg: "14px", xl: "20px" },
  fontFamily: "'Manrope Variable', system-ui, sans-serif",
  fontFamilyMonospace: "'JetBrains Mono Variable', ui-monospace, monospace",
  headings: {
    fontWeight: "650",
    sizes: {
      h1: { fontSize: "1.625rem", lineHeight: "1.25" },
      h2: { fontSize: "1.5rem", lineHeight: "1.25" },
      h3: { fontSize: "1.0625rem", lineHeight: "1.4" },
      h4: { fontSize: "1rem", lineHeight: "1.4" },
    },
  },
  cursorType: "pointer",
  components: {
    Button: Button.extend({ classNames: { root: classes.button } }),
    ActionIcon: ActionIcon.extend({ defaultProps: { variant: "subtle", color: "gray" } }),
    Input: Input.extend({ classNames: { wrapper: classes.input } }),
    Card: Card.extend({ defaultProps: { radius: "lg" } }),
    Paper: Paper.extend({ defaultProps: { radius: "lg", bg: "dark.6" } }),
  },
});

/**
 * The `light` variant (badges, alerts, icons) as a tint of the color itself. Mantine derives it from
 * the darkest shade, which nearly disappears on these surfaces and is dull for one-shade colors.
 */
export const cssVariablesResolver: CSSVariablesResolver = () => {
  const tints = { iris: [iris[5], iris[3]], gray: [dark[2], dark[1]] } as Record<string, string[]>;
  for (const [name, color] of Object.entries(STATUS_COLORS)) tints[name] = [color, color];
  const variables: Record<string, string> = {
    "--mantine-color-error": STATUS_COLORS.down,
    "--mantine-color-success": STATUS_COLORS.ok,
  };
  for (const [name, [tint, text]] of Object.entries(tints)) {
    variables[`--mantine-color-${name}-light`] = alpha(tint as string, 0.15);
    variables[`--mantine-color-${name}-light-hover`] = alpha(tint as string, 0.24);
    variables[`--mantine-color-${name}-light-color`] = text as string;
  }
  return { variables: {}, light: {}, dark: variables };
};
