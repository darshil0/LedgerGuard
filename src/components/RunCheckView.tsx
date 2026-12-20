import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Activity, AlertCircle, Loader2, Play, RefreshCw, Upload, X } from 'lucide-react';
import { readJsonResponse } from '../lib/api.ts';
import { formatQuoteValue } from '../lib/marketUtils.ts';
import { PRESET_SCENARIOS } from '../lib/sampleData.ts';
import type {
  CheckSuiteId,
  EnvironmentType,
  LiveMarketSnapshot,
  QaReport,
  ScreenCategory,
} from '../lib/types.ts';
import {
  ALLOWED_SCREENSHOT_MIMES,
  CHECK_SUITES,
  ENVIRONMENTS,
  SCREEN_CATEGORIES,
  validateQaRequest,
} from '../lib/validation.ts';
import type { QaRunnerPrefill } from './MarketFeedView.tsx';
import { formatUtcShort, SUITE_DISPLAY_NAMES } from './StatusIndicator.tsx';

interface RunCheckViewProps {
  marketSnapshot: LiveMarketSnapshot | null;
  isLoadingMarket: boolean;
  geminiConfigured: boolean | null;
  prefillDraft: QaRunnerPrefill | null;
  onClearPrefill: () => void;
  onRefreshMarket: () => void;
  onCancelMarket?: () => void;
  onReportCreated: (report: QaReport) => void;
}

const MAX_FILE_BYTES = 4 * 1024 * 1024;

export function RunCheckView({
  marketSnapshot,
  isLoadingMarket,
  geminiConfigured,
  prefillDraft,
  onClearPrefill,
  onRefreshMarket,
  onCancelMarket,
  onReportCreated,
}: RunCheckViewProps) {
  const [screenName, setScreenName] = useState('');
  const [category, setCategory] = useState<ScreenCategory>('Order Execution');
  const [environment, setEnvironment] = useState<EnvironmentType>('Staging');
  const [targetRoute, setTargetRoute] = useState('');
  const [specification, setSpecification] = useState('');
  const [suites, setSuites] = useState<CheckSuiteId[]>([
    'precision',
    'guardrails',
    'compliance',
  ]);
  const [parentReportId, setParentReportId] = useState<string | undefined>(undefined);
  const [includeLiveMarketContext, setIncludeLiveMarketContext] = useState(true);
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string | null>(null);
  const [screenshotBase64, setScreenshotBase64] = useState<string | undefined>(undefined);
  const [screenshotMimeType, setScreenshotMimeType] = useState<
    'image/png' | 'image/jpeg' | 'image/webp' | undefined
  >(undefined);
  const [screenshotName, setScreenshotName] = useState<string | null>(null);
  const [screenshotRedactionConfirmed, setScreenshotRedactionConfirmed] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitControllerRef = useRef<AbortController | null>(null);
  const fileReadSeqRef = useRef(0);

  useEffect(
    () => () => {
      submitControllerRef.current?.abort('unmounted');
      submitControllerRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (!prefillDraft) return;
    setScreenName(prefillDraft.screenName);
    setCategory(prefillDraft.category);
    setTargetRoute(prefillDraft.targetRoute);
    if (prefillDraft.environment) {
      setEnvironment(prefillDraft.environment);
    }
    setSuites(prefillDraft.suites);
    setSpecification(prefillDraft.specification);
    setParentReportId(prefillDraft.parentReportId);
    setIncludeLiveMarketContext(true);
    setFieldErrors({});
    setSubmitError(null);
    onClearPrefill();
  }, [prefillDraft, onClearPrefill]);

  const contextRates = useMemo(() => {
    if (!marketSnapshot || marketSnapshot.quotes.length === 0) return [];
    const picked = ['cb-btc-usd', 'ecb-eur-usd', 'ecb-usd-jpy', 'ust-treasury-bills']
      .map((id) => marketSnapshot.quotes.find((q) => q.id === id))
      .filter((q): q is NonNullable<typeof q> => Boolean(q));
    return picked.length > 0 ? picked : marketSnapshot.quotes.slice(0, 4);
  }, [marketSnapshot]);

  function applyPreset(presetId: string) {
    const preset = PRESET_SCENARIOS.find((p) => p.id === presetId);
    if (!preset) return;
    setScreenName(preset.screenName);
    setCategory(preset.category);
    setEnvironment(preset.environment);
    setTargetRoute(preset.targetRoute);
    setSuites(preset.suites);
    setSpecification(preset.specification);
    setFieldErrors({});
    setSubmitError(null);
  }

  function toggleSuite(suiteId: CheckSuiteId) {
    setSuites((prev) =>
      prev.includes(suiteId) ? prev.filter((s) => s !== suiteId) : [...prev, suiteId]
    );
    setFieldErrors((prev) => {
      if (!prev.suites) return prev;
      const next = { ...prev };
      delete next.suites;
      return next;
    });
  }

  function clearScreenshot() {
    fileReadSeqRef.current += 1;
    setScreenshotPreviewUrl(null);
    setScreenshotBase64(undefined);
    setScreenshotMimeType(undefined);
    setScreenshotName(null);
    setScreenshotRedactionConfirmed(false);
    setFieldErrors((prev) => {
      if (!prev.screenshotRedaction && !prev.screenshotBase64) return prev;
      const next = { ...prev };
      delete next.screenshotRedaction;
      delete next.screenshotBase64;
      return next;
    });
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const readSeq = ++fileReadSeqRef.current;

    if (!ALLOWED_SCREENSHOT_MIMES.includes(file.type as (typeof ALLOWED_SCREENSHOT_MIMES)[number])) {
      setFieldErrors((prev) => ({
        ...prev,
        screenshotBase64: 'Upload a PNG, JPEG, or WebP screenshot.',
      }));
      event.target.value = '';
      return;
    }

    if (file.size === 0) {
      setFieldErrors((prev) => ({
        ...prev,
        screenshotBase64: 'Selected screenshot file is empty.',
      }));
      event.target.value = '';
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setFieldErrors((prev) => ({
        ...prev,
        screenshotBase64: 'Screenshot must be 4 MB or smaller.',
      }));
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (readSeq !== fileReadSeqRef.current) return;
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const rawBase64 = commaIdx === -1 ? '' : result.slice(commaIdx + 1).trim();
      if (!rawBase64) {
        setFieldErrors((prev) => ({
          ...prev,
          screenshotBase64: 'Uploaded screenshot could not be encoded cleanly. Select another PNG, JPEG, or WebP file.',
        }));
        event.target.value = '';
        return;
      }
      setScreenshotPreviewUrl(result);
      setScreenshotBase64(rawBase64);
      setScreenshotMimeType(file.type as 'image/png' | 'image/jpeg' | 'image/webp');
      setScreenshotName(file.name);
      setScreenshotRedactionConfirmed(false);
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.screenshotBase64;
        delete next.screenshotMimeType;
        delete next.screenshotRedaction;
        return next;
      });
    };
    reader.onerror = () => {
      if (readSeq !== fileReadSeqRef.current) return;
      event.target.value = '';
      setFieldErrors((prev) => ({
        ...prev,
        screenshotBase64: 'Unable to read the selected screenshot file.',
      }));
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitError(null);

    const payload = {
      screenName,
      category,
      targetRoute: targetRoute.trim() || undefined,
      environment,
      specification,
      suites,
      includeLiveMarketContext,
      parentReportId,
      screenshotBase64,
      screenshotMimeType,
      screenshotRedactionConfirmed: screenshotBase64 ? screenshotRedactionConfirmed : undefined,
    };

    if (screenshotBase64 && !screenshotRedactionConfirmed) {
      setFieldErrors({
        screenshotRedactionConfirmed:
          'Confirm that the attached screenshot has sensitive card, SSN, and account details masked before submitting.',
      });
      setSubmitError('Confirm screenshot privacy redaction before submitting.');
      return;
    }

    const validation = validateQaRequest(payload);
    if (!validation.success) {
      setFieldErrors(validation.fieldErrors);
      setSubmitError(validation.message);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    submitControllerRef.current?.abort('superseded');
    const controller = new AbortController();
    submitControllerRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort('timeout'), 60_000);

    try {
      const response = await fetch('/api/qa/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validation.data),
        signal: controller.signal,
      });

      const body = await readJsonResponse<{
        report?: QaReport;
        error?: string;
        fieldErrors?: Record<string, string>;
      }>(response);

      if (submitControllerRef.current !== controller) return;

      if (!response.ok || !body.report) {
        if (body.fieldErrors) {
          setFieldErrors(body.fieldErrors);
        }
        setSubmitError(body.error ?? 'Failed to complete QA analysis.');
        return;
      }

      onReportCreated(body.report);
    } catch (error) {
      if (submitControllerRef.current === controller) {
        setSubmitError(
          controller.signal.aborted
            ? controller.signal.reason === 'timeout'
              ? 'QA analysis request timed out.'
              : 'QA analysis request was cancelled.'
            : error instanceof Error
              ? error.message
              : 'Network error while contacting the QA analysis server.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (submitControllerRef.current === controller) {
        submitControllerRef.current = null;
        setIsSubmitting(false);
      }
    }
  }

  function handleCancelSubmit() {
    submitControllerRef.current?.abort('user');
  }

  return (
    <div className="space-y-5">
      {geminiConfigured === false && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-medium">Gemini API key not detected on server</p>
            <p className="mt-0.5 text-amber-800 dark:text-amber-300/90">
              Configure <span className="font-mono">GEMINI_API_KEY</span> in your server environment
              to execute live AI checks. Form validation and sample audit inspection remain active.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Main Validated Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="xl:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800/80">
            <div>
              <h1 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Financial Screen Audit Runner
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Submit a screen specification, state payload, or UI capture for verification
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setScreenName('');
                setTargetRoute('');
                setSpecification('');
                setParentReportId(undefined);
                clearScreenshot();
                setFieldErrors({});
                setSubmitError(null);
              }}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              Clear Form
            </button>
          </div>

          {parentReportId && (
            <div
              role="status"
              className="rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-blue-900 dark:text-blue-200"
            >
              <span>
                Re-running check linked to baseline <span className="font-mono">{parentReportId.slice(0, 18)}</span> for automatic regression diffing.
              </span>
              <button
                type="button"
                onClick={() => setParentReportId(undefined)}
                className="text-xs font-medium underline underline-offset-4 cursor-pointer shrink-0"
              >
                Unlink
              </button>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="qa-screen-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
              >
                Screen Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="qa-screen-name"
                type="text"
                value={screenName}
                onChange={(e) => setScreenName(e.target.value)}
                placeholder="e.g., Equities Limit Order Ticket"
                aria-invalid={Boolean(fieldErrors.screenName)}
                aria-describedby={fieldErrors.screenName ? 'err-screenName' : undefined}
                className="w-full min-h-10 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {fieldErrors.screenName && (
                <p id="err-screenName" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                  {fieldErrors.screenName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="qa-category"
                className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
              >
                Financial Domain <span className="text-rose-500">*</span>
              </label>
              <select
                id="qa-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ScreenCategory)}
                className="w-full min-h-10 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {SCREEN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="qa-target-route"
                className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
              >
                Target Route or Staging URL
              </label>
              <input
                id="qa-target-route"
                type="text"
                value={targetRoute}
                onChange={(e) => setTargetRoute(e.target.value)}
                placeholder="/trade/equities/order-ticket"
                aria-invalid={Boolean(fieldErrors.targetRoute)}
                aria-describedby={fieldErrors.targetRoute ? 'err-targetRoute' : undefined}
                className="w-full min-h-10 px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {fieldErrors.targetRoute && (
                <p id="err-targetRoute" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                  {fieldErrors.targetRoute}
                </p>
              )}
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
                Environment
              </span>
              <div
                role="group"
                aria-label="Target environment"
                className="grid grid-cols-3 gap-1 p-1 min-h-10 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                {ENVIRONMENTS.map((env) => (
                  <button
                    key={env}
                    type="button"
                    onClick={() => setEnvironment(env)}
                    aria-pressed={environment === env}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      environment === env
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {env}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Check Suites */}
          <fieldset aria-describedby={fieldErrors.suites ? 'err-suites' : undefined}>
            <legend className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-2">
              QA Verification Suites <span className="text-rose-500">*</span>
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {CHECK_SUITES.map((suiteId) => {
                const checked = suites.includes(suiteId);
                return (
                  <label
                    key={suiteId}
                    className={`min-h-10 flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/30 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSuite(suiteId)}
                      className="rounded border-slate-300 dark:border-slate-700 accent-blue-600 focus:ring-blue-500"
                    />
                    <span className="font-medium">{SUITE_DISPLAY_NAMES[suiteId]}</span>
                  </label>
                );
              })}
            </div>
            {fieldErrors.suites && (
              <p id="err-suites" className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
                {fieldErrors.suites}
              </p>
            )}
          </fieldset>

          {/* Specification Textarea */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="qa-specification"
                className="block text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Screen Specification, Business Rules, or State JSON{' '}
                <span className="text-rose-500">*</span>
              </label>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {specification.length} / 12,000
              </span>
            </div>
            <textarea
              id="qa-specification"
              rows={8}
              value={specification}
              onChange={(e) => setSpecification(e.target.value)}
              placeholder="Paste order ticket rules, rounding behavior, state JSON, or component behavior to audit..."
              aria-invalid={Boolean(fieldErrors.specification)}
              aria-describedby={fieldErrors.specification ? 'err-specification' : undefined}
              className="w-full px-3 py-2.5 text-xs font-mono leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {fieldErrors.specification && (
              <p id="err-specification" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {fieldErrors.specification}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Card numbers (PAN), SSNs, labeled account/routing numbers, emails, phone numbers, and API tokens are automatically redacted before model submission.
            </p>
          </div>

          {/* Optional Screenshot Upload */}
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
              Optional Screen Capture (PNG, JPEG, WebP up to 4 MB)
            </span>

            {!screenshotPreviewUrl ? (
              <label className="flex items-center justify-center gap-2 px-4 py-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500 bg-slate-50/50 dark:bg-slate-900/40 text-xs text-slate-600 dark:text-slate-300 cursor-pointer transition-colors">
                <Upload className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>Attach trading or finance UI screenshot for visual inspection</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-4 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={screenshotPreviewUrl}
                      alt="Uploaded UI screenshot preview"
                      className="w-16 h-12 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {screenshotName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {screenshotMimeType}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearScreenshot}
                    aria-label="Remove uploaded screenshot"
                    className="min-w-9 min-h-9 flex items-center justify-center rounded-md text-slate-500 hover:text-rose-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={screenshotRedactionConfirmed}
                    aria-invalid={Boolean(
                      fieldErrors.screenshotRedactionConfirmed || fieldErrors.screenshotRedaction
                    )}
                    aria-describedby={
                      fieldErrors.screenshotRedactionConfirmed || fieldErrors.screenshotRedaction
                        ? 'err-screenshotRedaction'
                        : undefined
                    }
                    onChange={(e) => {
                      setScreenshotRedactionConfirmed(e.target.checked);
                      if (e.target.checked) {
                        setFieldErrors((prev) => {
                          if (!prev.screenshotRedactionConfirmed && !prev.screenshotRedaction) {
                            return prev;
                          }
                          const next = { ...prev };
                          delete next.screenshotRedactionConfirmed;
                          delete next.screenshotRedaction;
                          return next;
                        });
                      }
                    }}
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-700 accent-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    I confirm this screenshot contains no unredacted payment card numbers, SSNs, or private customer account details.
                  </span>
                </label>

                {(fieldErrors.screenshotRedactionConfirmed || fieldErrors.screenshotRedaction) && (
                  <p id="err-screenshotRedaction" className="text-xs text-rose-600 dark:text-rose-400">
                    {fieldErrors.screenshotRedactionConfirmed || fieldErrors.screenshotRedaction}
                  </p>
                )}
              </div>
            )}

            {fieldErrors.screenshotBase64 && (
              <p id="err-screenshotBase64" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                {fieldErrors.screenshotBase64}
              </p>
            )}
          </div>

          {/* Submit Action */}
          <div className="pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Executes deterministic financial pre-checks plus server-side Gemini audit.
            </p>
            <div className="flex items-center gap-2.5 shrink-0">
              {isSubmitting && (
                <button
                  type="button"
                  onClick={handleCancelSubmit}
                  className="min-h-10 inline-flex items-center justify-center px-4 py-2.5 text-sm font-medium text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={isSubmitting}
                aria-busy={isSubmitting}
                className="min-h-10 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Running Audit...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>Run Gemini QA Check</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Right Side Rail: Sample Presets & Live Market Reference Context */}
        <aside className="xl:col-span-4 space-y-5 xl:sticky xl:top-22">
          {/* Preset Loader */}
          <section
            aria-label="Preset screen scenarios"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] overflow-hidden"
          >
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Load Sample Financial Screen Spec
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Populate realistic trading or compliance specs to test immediately
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {PRESET_SCENARIOS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-500"
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    {preset.label}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {preset.category} · {preset.environment}
                  </p>
                </button>
              ))}
            </div>
          </section>

          {/* Real-Time Market Grounding Control */}
          <section
            aria-label="Real-time market context"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-500 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Live Market Grounding
                </h2>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {isLoadingMarket && onCancelMarket && (
                  <button
                    type="button"
                    onClick={onCancelMarket}
                    className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRefreshMarket}
                  disabled={isLoadingMarket}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isLoadingMarket ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={includeLiveMarketContext}
                onChange={(e) => setIncludeLiveMarketContext(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 dark:border-slate-700 accent-blue-600 focus:ring-blue-500"
              />
              <span className="text-slate-700 dark:text-slate-200 leading-relaxed">
                Ground audit with live market rates (Coinbase, CoinGecko, ECB FX &amp; U.S. Treasury)
              </span>
            </label>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
              {contextRates.length > 0 ? (
                <>
                  {contextRates.map((q) => (
                    <div
                      key={q.id}
                      className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                    >
                      <span className="text-slate-500 dark:text-slate-400">{q.symbol}</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {formatQuoteValue(q)}
                      </span>
                    </div>
                  ))}
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 pt-1">
                    Snapshot: {formatUtcShort(marketSnapshot!.fetchedAt)}
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isLoadingMarket
                    ? 'Fetching live Coinbase, ECB FX, and Treasury feeds...'
                    : 'Server attaches fresh market snapshot at execution time.'}
                </p>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
