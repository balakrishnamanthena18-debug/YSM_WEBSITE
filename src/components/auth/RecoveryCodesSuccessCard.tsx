'use client';

import React, { useState } from 'react';
import {
  downloadRecoveryCodesPdf,
  downloadRecoveryCodesTxt,
} from '@/lib/auth/recovery-codes-download';

interface RecoveryCodesSuccessCardProps {
  recoveryCodes: string[];
  onContinue: () => void;
}

export function RecoveryCodesSuccessCard({
  recoveryCodes,
  onContinue,
}: RecoveryCodesSuccessCardProps) {
  const [copied, setCopied] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored if clipboard permission denied
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[#176B68] font-mono">
          MFA Recovery Codes
        </span>
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#EBF7F5] text-[#176B68] border border-[#16B6B8]/30">
          {recoveryCodes.length} of {recoveryCodes.length} remaining
        </span>
      </div>

      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
        <strong>Shown only once:</strong> Each recovery code can be used <strong>only once</strong>. Once you close this screen, these codes cannot be viewed or downloaded again.
      </div>

      <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-[#F8FAFA] border border-[#E3ECEA] font-mono text-xs font-bold text-[#102B46] text-center">
        {recoveryCodes.map((code) => (
          <div
            key={code}
            className="py-1.5 px-2 bg-white rounded-lg border border-[#E3ECEA] select-all"
          >
            {code}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => downloadRecoveryCodesTxt(recoveryCodes)}
          className="w-full py-2.5 px-3 rounded-xl font-bold text-xs bg-[#176B68] hover:bg-[#104E4D] text-white transition-colors shadow-xs cursor-pointer"
        >
          Download Recovery Codes (.txt)
        </button>

        <button
          type="button"
          onClick={() => downloadRecoveryCodesPdf(recoveryCodes)}
          className="w-full py-2.5 px-3 rounded-xl font-bold text-xs border border-[#176B68]/30 bg-[#EBF7F5] hover:bg-[#D9F0EC] text-[#102B46] transition-colors cursor-pointer"
        >
          Download Printable PDF
        </button>
      </div>

      <button
        type="button"
        onClick={handleCopyAll}
        className="w-full py-2 px-3 rounded-xl font-semibold text-xs border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] text-[#586765] transition-colors cursor-pointer"
      >
        {copied ? 'Copied all 8 codes to clipboard' : 'Copy All Codes'}
      </button>

      <label className="flex items-start gap-2.5 p-3 rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] text-xs text-[#111817] cursor-pointer">
        <input
          type="checkbox"
          checked={savedConfirmed}
          onChange={(e) => setSavedConfirmed(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[#176B68]"
        />
        <span className="font-medium">
          I have securely saved my recovery codes
        </span>
      </label>

      <button
        type="button"
        disabled={!savedConfirmed}
        onClick={onContinue}
        className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-[#102B46] text-white hover:bg-[#0B1E33] transition-colors shadow-sm disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
      >
        Finish Enrollment &amp; Continue
      </button>
    </div>
  );
}
