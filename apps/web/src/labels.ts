/** Names shown for values the API returns as identifiers. */
export const ROLE_LABELS = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;

export const ROLE_HINTS = {
  owner: "Everything, including managing members and deleting the workspace",
  editor: "Edit content",
  viewer: "Read only",
} as const;
