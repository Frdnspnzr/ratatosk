---

id: RTK-7
title: Hardware inventory
type: Feature
status: Implemented
priority: medium
labels: [Inventory]
milestone: "0.2"
blocked_by: [RTK-5]
---

What was bought, when, for how much, and is it still under warranty?

## Acceptance criteria

- Fields: category, manufacturer, model, serial number, purchase date, price with currency, seller, warranty end, location, condition (in use, spare, broken, disposed), notes.
- A quantity; entries with more than one show how many are in use.
- Devices link to hardware, optionally. Creating both in one step is possible.
- Money is stored as integer minor units.

## Notes

"In use" counts linked devices. Storages and cables can be linked once they exist (0.5, 0.6), so a
box of cables shows none in use until then.
