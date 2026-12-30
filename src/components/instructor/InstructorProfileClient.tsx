'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { updateOwnInstructorProfileAction } from '@/app/actions/instructor';

interface InstructorProfileClientProps {
  initialName: string;
  initialTitle: string;
  initialBio: string;
  initialExpertise: string[];
  email: string;
  role: string;
  assignedCoursesCount: number;
}

export function InstructorProfileClient({
  initialName,
  initialTitle,
  initialBio,
  initialExpertise,
  email,
  role,
  assignedCoursesCount,
}: InstructorProfileClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState(initialName);
  const [title, setTitle] = useState(initialTitle);
  const [bio, setBio] = useState(initialBio);
  const [expertiseText, setExpertiseText] = useState(initialExpertise.join(', '));
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const expertise = expertiseText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    startTransition(async () => {
      const res = await updateOwnInstructorProfileAction({ name, title, bio, expertise });
      setFeedback({ type: res.success ? 'ok' : 'err', text: res.message });
      if (res.success) router.refresh();
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white rounded-2xl border border-[#D7E7ED] p-6 space-y-5 max-w-2xl shadow-2xs text-xs"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
        <div>
          <span className="text-[#556D76] block">Registered Email (read-only)</span>
          <strong className="font-mono text-[#082F3A] break-all">{email}</strong>
        </div>
        <div>
          <span className="text-[#556D76] block">Role / Assigned Courses (read-only)</span>
          <strong className="font-mono uppercase text-[#094860]">
            {role} &bull; {assignedCoursesCount} Course(s)
          </strong>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-4 py-2.5 font-medium border ${
            feedback.type === 'ok'
              ? 'bg-[#E6F4F8] border-[#0EA5B7]/35 text-[#094860]'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <label className="block font-semibold text-[#082F3A]">
        Display Name
        <input
          type="text"
          required
          minLength={2}
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full h-10 px-3 rounded-xl border border-[#D7E7ED] font-normal"
        />
      </label>

      <label className="block font-semibold text-[#082F3A]">
        Professional Headline
        <input
          type="text"
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Principal Data Engineering Instructor"
          className="mt-1 w-full h-10 px-3 rounded-xl border border-[#D7E7ED] font-normal"
        />
      </label>

      <label className="block font-semibold text-[#082F3A]">
        Biography &amp; Teaching Experience
        <textarea
          rows={4}
          maxLength={2000}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Share your industry experience and teaching focus..."
          className="mt-1 w-full p-3 rounded-xl border border-[#D7E7ED] font-normal"
        />
      </label>

      <label className="block font-semibold text-[#082F3A]">
        Skills &amp; Expertise (comma-separated)
        <input
          type="text"
          value={expertiseText}
          onChange={(e) => setExpertiseText(e.target.value)}
          placeholder="SQL, Python, Power BI, Databricks, Azure"
          className="mt-1 w-full h-10 px-3 rounded-xl border border-[#D7E7ED] font-normal"
        />
      </label>

      <div className="pt-2">
        <button
          type="submit"
          disabled={isPending}
          className="h-10 px-6 rounded-xl bg-[#094860] hover:bg-[#073649] text-white font-semibold cursor-pointer disabled:opacity-60"
        >
          {isPending ? 'Saving...' : 'Save Profile'}
        </button>
      </div>
    </form>
  );
}
