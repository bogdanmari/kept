// Проблемы с файлами папки Kept, которые нужно показать человеку (битый файл настроек, удалённый файл агента…).
import { useEffect, useState } from 'react';

export type VaultIssue = { id: string; text: string; action?: { label: string; run: () => void | Promise<void> } };

let issues: VaultIssue[] = [];
const subs = new Set<() => void>();

function emit() {
  subs.forEach((s) => {
    try {
      s();
    } catch {}
  });
}

export function setIssue(issue: VaultIssue) {
  issues = [...issues.filter((i) => i.id !== issue.id), issue];
  emit();
}

export function clearIssue(id: string) {
  if (!issues.some((i) => i.id === id)) return;
  issues = issues.filter((i) => i.id !== id);
  emit();
}

export function hasIssue(id: string) {
  return issues.some((i) => i.id === id);
}

export function useVaultIssues(): VaultIssue[] {
  const [, setN] = useState(0);
  useEffect(() => {
    const s = () => setN((n) => n + 1);
    subs.add(s);
    return () => void subs.delete(s);
  }, []);
  return issues;
}

/** Ход пересборки из папки: показывается в настройках. */
export type Progress = { text: string; done: number; total: number } | null;
let progress: Progress = null;
const psubs = new Set<() => void>();

export function setProgress(p: Progress) {
  progress = p;
  psubs.forEach((s) => s());
}

export function useVaultProgress(): Progress {
  const [, setN] = useState(0);
  useEffect(() => {
    const s = () => setN((n) => n + 1);
    psubs.add(s);
    return () => void psubs.delete(s);
  }, []);
  return progress;
}
