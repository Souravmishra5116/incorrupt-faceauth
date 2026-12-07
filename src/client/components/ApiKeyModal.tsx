import React, { useState } from 'react';
import { Copy, Check, Eye, EyeOff, Download, ShieldAlert, X } from 'lucide-react';

interface ApiKeyModalProps {
  rawKey: string;
  keyName?: string;
  environment?: string;
  appName?: string;
  onClose: () => void;
}

export function ApiKeyModal({
  rawKey,
  keyName = 'API Key',
  environment = 'development',
  appName = 'Application',
  onClose,
}: ApiKeyModalProps) {
  const [visible, setVisible] = useState(true);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const triggerDownload = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadTxt = () => {
    const txt = [
      'INCORRUPT FaceAuth SDK — API Credential',
      `Application: ${appName}`,
      `Key Label: ${keyName}`,
      `Environment: ${environment}`,
      `Generated At: ${new Date().toISOString()}`,
      '',
      `X-API-Key: ${rawKey}`,
      '',
      'WARNING: Store this key securely. It is hashed with SHA-256 on the server and cannot be retrieved again.',
    ].join('\n');
    triggerDownload(`incorrupt-apikey-${environment}.txt`, txt, 'text/plain;charset=utf-8');
  };

  const handleDownloadJson = () => {
    const payload = {
      provider: 'INCORRUPT FaceAuth SDK',
      application: appName,
      keyName,
      environment,
      generatedAt: new Date().toISOString(),
      apiKey: rawKey,
    };
    triggerDownload(
      `incorrupt-apikey-${environment}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const maskedKey = `${rawKey.slice(0, 14)}${'•'.repeat(Math.max(8, rawKey.length - 18))}${rawKey.slice(-4)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-key-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 id="api-key-modal-title" className="text-base font-bold text-slate-900">
              Save Your New API Key Now
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {appName} · {keyName} · <span className="uppercase font-mono">{environment}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <strong>One-Time Display Security Policy:</strong> For your protection, only the SHA-256 hash and masked prefix are persisted. You will not be able to reveal this raw key again after closing this window.
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Complete API Key (X-API-Key)
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1 px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono text-xs text-slate-900 break-all select-all">
                {visible ? rawKey : maskedKey}
              </div>
              <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                className="p-2.5 rounded-lg border border-slate-300 text-slate-600 bg-white hover:bg-slate-50 transition-colors"
                title={visible ? 'Hide Key' : 'Show Key'}
              >
                {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied!' : 'Copy Key'}
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 rounded-lg text-slate-800 whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download .TXT
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 rounded-lg text-slate-800 whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download .JSON
            </button>
          </div>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap transition-colors"
          >
            I Have Saved This Key
          </button>
        </div>
      </div>
    </div>
  );
}
