# Design

How the UI looks. Built with Mantine components and its theme
([`theme.ts`](../apps/web/src/theme.ts)); custom styles are CSS modules. No utility-class CSS.

- **Dark only** for now. Surfaces are near-black with a violet tint, in three steps: page, card,
  raised. Every color is a theme variable, so a light scheme can be added.
- **Violet is the accent**, for the selected thing and the primary action. Green, yellow and red
  belong to status and to the outcome of an action (saved, failed, delete), never to decoration.
- **Status is never color alone.** OK is a dot, Warning a square, Down a diamond, Affected a ring with
  a dashed outline, always with a word next to it or in its accessible name.
- **Glow is rare**: the primary button and what is down right now. Nothing else glows.
- **Manrope** for text, **JetBrains Mono** for technical values (addresses, times, versions). Both
  are bundled (SIL Open Font License, npm packages from Fontsource); the app loads nothing from other
  servers.
- **Overview by layers.** The dashboard shows everything from the internet down to the services as one
  row per layer. Focusing a thing that is down keeps it and what it affects bright and dims the rest.
- **Roles are pills**, wherever a device appears, always all of them.
- **The address map has a color per role**, the only place where roles have one. None is a status
  color or the accent, they differ in lightness as well as in hue, and an icon goes with each. The
  form says how an address came about: filled, filled with a folded corner (static lease), outlined
  (dynamic lease). The DHCP range is a band behind its addresses.
- **The sidebar is the navigation**: Dashboard, then the groups Infrastructure, Network, Inventory and
  Setup, and the account menu at the bottom. On a phone it is a drawer. The areas are listed in
  [`sections.ts`](../apps/web/src/sections.ts); one that isn't built yet says what it will show and in
  which version.
- **Lists are compact tables** in a card, grouped by location, with children indented below their
  cluster.
- **Lists that can get very long** scroll in their own card with a fixed header, render only the rows
  in view and have their filters above. Actions for one row are in a menu at its end.
- **A device page** starts with its way to the internet, then metrics, what is attached and running,
  connections, interfaces, recent changes. A device with several roles has one section per role.
