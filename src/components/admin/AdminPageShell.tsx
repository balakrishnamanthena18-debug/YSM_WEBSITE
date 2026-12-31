import React from 'react';

interface AdminPageShellProps {
  eyebrow: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function AdminPageShell({
  eyebrow,
  title,
  description,
  actions,
  children,
}: AdminPageShellProps) {
  return (
    <div className="p-6 sm:p-8 lg:p-10 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E3ECEA] pb-6">
        <div>
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#176B68] block mb-1">
            {eyebrow}
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111817]">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-[#586765] mt-1">{description}</p>
        </div>
        {actions && <div className="flex items-center gap-2.5 shrink-0">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

interface PendingSchemaNoticeProps {
  moduleName: string;
  reason: string;
  requiredTable: string;
  notes?: string;
}

export function PendingSchemaNotice({
  moduleName,
  reason,
  requiredTable,
  notes,
}: PendingSchemaNoticeProps) {
  return (
    <div className="rounded-2xl bg-white border border-[#D7E7ED] p-6 shadow-2xs space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider bg-[#E6F4F8] text-[#094860] border border-[#B8D8E3]">
          Planned for Next Phase
        </span>
        <h2 className="text-base font-bold text-[#111817]">{moduleName}</h2>
      </div>
      <p className="text-sm text-[#4C6670] leading-relaxed">{reason}</p>
      <div className="rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] px-4 py-3 text-xs text-[#082F3A]">
        <span className="font-semibold text-[#094860]">Upcoming development scope:</span>{' '}
        <span className="font-mono text-[#4C6670]">{requiredTable}</span>
      </div>
      {notes && <p className="text-xs text-[#586765]">{notes}</p>}
    </div>
  );
}
