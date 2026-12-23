import type { Role } from "@/lib/types";

/** 管理画面で直せる項目 (SPEC.md §8.9) */
export interface ProfileFields {
  displayName: string;
  generation: number;
  mainGenreId: number;
  role: Role;
  /** 0043 の無い DB と、付けられない役割 (OB・閲覧のみ) では undefined */
  isOrganizer?: boolean;
}

/**
 * 変えた項目だけを取り出す (v1.90)。
 *
 * 触っていない項目まで送ると、古い画面から名前を直しただけで、
 * ほかの3役が変えた権限を元に戻してしまう。
 */
export function changedFields(before: ProfileFields, after: ProfileFields): Partial<ProfileFields> {
  const patch: Partial<ProfileFields> = {};
  if (after.displayName !== before.displayName) patch.displayName = after.displayName;
  if (after.generation !== before.generation) patch.generation = after.generation;
  if (after.mainGenreId !== before.mainGenreId) patch.mainGenreId = after.mainGenreId;
  if (after.role !== before.role) patch.role = after.role;
  if (after.isOrganizer !== undefined && after.isOrganizer !== (before.isOrganizer ?? false)) {
    patch.isOrganizer = after.isOrganizer;
  }
  return patch;
}
