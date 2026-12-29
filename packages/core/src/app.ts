/**
 * What kind of app this is: a property of Ratatosk, not of an installation, so it is a constant and
 * not an environment variable (docs/platform.md#single-person-mode).
 *
 * Single-person mode: nobody shares. Every account has exactly one workspace, created for it;
 * the web app hides choosing, creating, sharing and deleting workspaces and the user
 * administration, and the API refuses them (docs/platform.md#single-person-mode). The data model
 * is the same either way (ADR 0027).
 */
export const SINGLE_PERSON_MODE: boolean = true;

/** Name of the workspace created for an account in single-person mode (renamable). */
export const SINGLE_PERSON_WORKSPACE_NAME = "My infrastructure";
