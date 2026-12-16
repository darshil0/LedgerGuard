import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { CheckStatus, CheckSuiteId, SeverityLevel } from '../lib/types.ts';

export function StatusIndicator({ status }: { status: CheckStatus }) {
  if (status === 'passed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Passed</span>
      </span>
    );
  }
  if (status === 'warning') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Warning</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
      <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Failed</span>
    </span>
  );
}

export function SeverityText({ severity }: { severity: SeverityLevel }) {
  const styles: Record<SeverityLevel, string> = {
    critical: 'text-rose-700 dark:text-rose-400 font-semibold',
    high: 'text-amber-700 dark:text-amber-400 font-medium',
    medium: 'text-slate-700 dark:text-slate-300 font-medium',
    low: 'text-slate-500 dark:text-slate-400 font-normal',
  };

  const labels: Record<SeverityLevel, string> = {
    critical: 'Critical',
    high: 'High',
    medium: 'Medium',
    low: 'Low',
  };

  return <span className={`text-xs ${styles[severity]}`}>{labels[severity]}</span>;
}

export const SUITE_DISPLAY_NAMES: Record<CheckSuiteId, string> = {
  precision: 'Precision & Rounding',
  guardrails: 'Order Guardrails',
  compliance: 'Compliance & Fees',
  accessibility: 'Accessibility',
  'edge-cases': 'Edge-Case Stress',
};

export function formatUtcShort(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return iso;
    }
    const formatted = date.toLocaleString('en-US', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    return `${formatted} UTC`;
  } catch {
    return iso;
  }
}
