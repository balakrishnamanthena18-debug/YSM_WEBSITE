'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/authorization';
import { getPool } from '@/lib/db/postgres';
import { logAuditAction } from '@/lib/db';
import {
  deletePlacementAssetByUrl,
  isAllowedCandidateImageUrl,
  isAllowedCompanyLogoUrl,
} from '@/lib/storage/placement-storage';

export interface PlacementFormInput {
  candidateName: string;
  candidateImageUrl: string;
  candidateLocation?: string;
  companyName: string;
  companyLogoUrl?: string;
  jobTitle: string;
  employmentType?: string;
  courseId: string;
  placementDate: string;
  courseCompletionDate?: string;
  testimonial?: string;
  linkedinUrl?: string;
  isFeatured?: boolean;
  displayOrder?: number;
  consentConfirmed?: boolean;
  status: 'draft' | 'published';
}

function isSafeUrl(url: string, allowRelative = false): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValidIsoDate(val?: string): boolean {
  if (!val) return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(val.trim()) && !Number.isNaN(Date.parse(val));
}

function normalizeInput(input: PlacementFormInput) {
  const candidateName = (input.candidateName || '').trim();
  const candidateImageUrl = (input.candidateImageUrl || '').trim();
  const candidateLocation = (input.candidateLocation || '').trim() || null;
  const companyName = (input.companyName || '').trim();
  const companyLogoUrl = (input.companyLogoUrl || '').trim() || null;
  const jobTitle = (input.jobTitle || '').trim();
  const employmentType = (input.employmentType || '').trim() || null;
  const courseId = (input.courseId || '').trim();
  const placementDate = (input.placementDate || '').trim();
  const courseCompletionDate = (input.courseCompletionDate || '').trim() || null;
  const testimonial = (input.testimonial || '').trim() || null;
  const linkedinUrl = (input.linkedinUrl || '').trim() || null;
  const isFeatured = Boolean(input.isFeatured);
  const displayOrder = Number.isFinite(input.displayOrder) ? Math.trunc(Number(input.displayOrder)) : 0;
  const consentConfirmed = Boolean(input.consentConfirmed);
  const status: 'draft' | 'published' = input.status === 'published' ? 'published' : 'draft';

  if (candidateName.length < 2 || candidateName.length > 255) {
    throw new Error('Candidate full name must be between 2 and 255 characters.');
  }
  if (!isAllowedCandidateImageUrl(candidateImageUrl)) {
    throw new Error('Candidate photograph must be uploaded to the approved placement-assets storage bucket.');
  }
  if (companyName.length < 2 || companyName.length > 255) {
    throw new Error('Company name must be between 2 and 255 characters.');
  }
  if (companyLogoUrl && !isAllowedCompanyLogoUrl(companyLogoUrl)) {
    throw new Error('Company logo must use the approved placement-assets bucket or an allowlisted /logos/ asset.');
  }
  if (status === 'published' && !consentConfirmed) {
    throw new Error('Candidate consent confirmation is required before publishing a placement profile.');
  }
  if (jobTitle.length < 2 || jobTitle.length > 255) {
    throw new Error('Job designation must be between 2 and 255 characters.');
  }
  if (!courseId) {
    throw new Error('Please select a completed course.');
  }
  if (!isValidIsoDate(placementDate)) {
    throw new Error('Please enter a valid placement date (YYYY-MM-DD).');
  }
  if (courseCompletionDate && !isValidIsoDate(courseCompletionDate)) {
    throw new Error('Course completion date must be in YYYY-MM-DD format.');
  }
  if (testimonial && testimonial.length > 600) {
    throw new Error('Testimonial must be 600 characters or fewer.');
  }
  if (linkedinUrl && !isSafeUrl(linkedinUrl, false)) {
    throw new Error('LinkedIn profile URL must start with https:// or http://.');
  }

  return {
    candidateName,
    candidateImageUrl,
    candidateLocation,
    companyName,
    companyLogoUrl,
    jobTitle,
    employmentType,
    courseId,
    placementDate,
    courseCompletionDate,
    testimonial,
    linkedinUrl,
    isFeatured,
    displayOrder,
    consentConfirmed,
    status,
  };
}

export async function createPlacementAction(input: PlacementFormInput) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  try {
    const v = normalizeInput(input);
    const courseCheck = await pool.query(`SELECT id FROM public.courses WHERE id = $1 LIMIT 1`, [v.courseId]);
    if (courseCheck.rows.length === 0) {
      return { success: false, error: 'Selected course does not exist.' };
    }

    const id = `plc_${crypto.randomBytes(8).toString('hex')}`;
    await pool.query(
      `INSERT INTO public.placement_profiles (
         id, candidate_name, candidate_image_url, candidate_location,
         company_name, company_logo_url, job_title, employment_type,
         course_id, placement_date, course_completion_date,
         testimonial, linkedin_url, is_featured, display_order,
         consent_confirmed, consent_recorded_at, status, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,CASE WHEN $16 THEN NOW() ELSE NULL END,$17,$18)`,
      [
        id,
        v.candidateName,
        v.candidateImageUrl,
        v.candidateLocation,
        v.companyName,
        v.companyLogoUrl,
        v.jobTitle,
        v.employmentType,
        v.courseId,
        v.placementDate,
        v.courseCompletionDate,
        v.testimonial,
        v.linkedinUrl,
        v.isFeatured,
        v.displayOrder,
        v.consentConfirmed,
        v.status,
        admin.id,
      ]
    );

    logAuditAction(admin.id, 'PLACEMENT_CREATED', 'PlacementProfile', id, {
      candidateName: v.candidateName,
      companyName: v.companyName,
      consentConfirmed: v.consentConfirmed,
      status: v.status,
    });

    revalidatePath('/');
    revalidatePath('/admin/placements');
    return { success: true, id };
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return {
        success: false,
        error: 'Pending migration: apply 20261224000004_placement_profiles.sql after owner approval.',
      };
    }
    return { success: false, error: err instanceof Error ? err.message : 'Failed to create placement profile.' };
  }
}

export async function updatePlacementAction(id: string, input: PlacementFormInput) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  try {
    const v = normalizeInput(input);
    const existingRes = await pool.query<{
      candidate_image_url: string;
      company_logo_url: string | null;
    }>(
      `SELECT candidate_image_url, company_logo_url FROM public.placement_profiles WHERE id = $1 LIMIT 1`,
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      return { success: false, error: 'Placement profile not found.' };
    }

    const courseCheck = await pool.query(`SELECT id FROM public.courses WHERE id = $1 LIMIT 1`, [v.courseId]);
    if (courseCheck.rows.length === 0) {
      return { success: false, error: 'Selected course does not exist.' };
    }

    await pool.query(
      `UPDATE public.placement_profiles
       SET candidate_name = $2,
           candidate_image_url = $3,
           candidate_location = $4,
           company_name = $5,
           company_logo_url = $6,
           job_title = $7,
           employment_type = $8,
           course_id = $9,
           placement_date = $10,
           course_completion_date = $11,
           testimonial = $12,
           linkedin_url = $13,
           is_featured = $14,
           display_order = $15,
           consent_confirmed = $16,
           consent_recorded_at = CASE
             WHEN $16 = TRUE THEN COALESCE(consent_recorded_at, NOW())
             ELSE NULL
           END,
           status = $17,
           updated_at = NOW()
       WHERE id = $1`,
      [
        id,
        v.candidateName,
        v.candidateImageUrl,
        v.candidateLocation,
        v.companyName,
        v.companyLogoUrl,
        v.jobTitle,
        v.employmentType,
        v.courseId,
        v.placementDate,
        v.courseCompletionDate,
        v.testimonial,
        v.linkedinUrl,
        v.isFeatured,
        v.displayOrder,
        v.consentConfirmed,
        v.status,
      ]
    );

    if (existing.candidate_image_url !== v.candidateImageUrl) {
      await deletePlacementAssetByUrl(existing.candidate_image_url);
    }
    if (existing.company_logo_url && existing.company_logo_url !== v.companyLogoUrl) {
      await deletePlacementAssetByUrl(existing.company_logo_url);
    }

    logAuditAction(admin.id, 'PLACEMENT_UPDATED', 'PlacementProfile', id, {
      candidateName: v.candidateName,
      companyName: v.companyName,
      consentConfirmed: v.consentConfirmed,
      status: v.status,
    });

    revalidatePath('/');
    revalidatePath('/admin/placements');
    return { success: true };
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return {
        success: false,
        error: 'Pending migration: apply 20261224000004_placement_profiles.sql after owner approval.',
      };
    }
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update placement profile.' };
  }
}

export async function deletePlacementAction(id: string) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  try {
    const res = await pool.query<{
      candidate_image_url: string;
      company_logo_url: string | null;
    }>(
      `DELETE FROM public.placement_profiles WHERE id = $1
       RETURNING candidate_image_url, company_logo_url`,
      [id]
    );
    const deleted = res.rows[0];
    if (!deleted) {
      return { success: false, error: 'Placement profile not found.' };
    }

    await Promise.all([
      deletePlacementAssetByUrl(deleted.candidate_image_url),
      deletePlacementAssetByUrl(deleted.company_logo_url),
    ]);

    logAuditAction(admin.id, 'PLACEMENT_DELETED', 'PlacementProfile', id, {});
    revalidatePath('/');
    revalidatePath('/admin/placements');
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to delete placement profile.' };
  }
}

export async function togglePlacementStatusAction(id: string, status: 'draft' | 'published') {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const nextStatus = status === 'published' ? 'published' : 'draft';
  if (nextStatus === 'published') {
    const chk = await pool.query<{ consent_confirmed: boolean }>(
      `SELECT consent_confirmed FROM public.placement_profiles WHERE id = $1 LIMIT 1`,
      [id]
    );
    if (chk.rows.length === 0) {
      return { success: false, error: 'Placement profile not found.' };
    }
    if (!chk.rows[0].consent_confirmed) {
      return {
        success: false,
        error: 'Cannot publish without documented candidate consent. Edit the profile and confirm consent first.',
      };
    }
  }

  const res = await pool.query(
    `UPDATE public.placement_profiles SET status = $2, updated_at = NOW() WHERE id = $1`,
    [id, nextStatus]
  );
  if ((res.rowCount ?? 0) === 0) {
    return { success: false, error: 'Placement profile not found.' };
  }

  logAuditAction(admin.id, 'PLACEMENT_STATUS_CHANGED', 'PlacementProfile', id, { status: nextStatus });
  revalidatePath('/');
  revalidatePath('/admin/placements');
  return { success: true };
}

export async function updatePlacementOrderAction(id: string, displayOrder: number) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const cleanOrder = Math.trunc(Number(displayOrder) || 0);
  const res = await pool.query(
    `UPDATE public.placement_profiles SET display_order = $2, updated_at = NOW() WHERE id = $1`,
    [id, cleanOrder]
  );
  if ((res.rowCount ?? 0) === 0) {
    return { success: false, error: 'Placement profile not found.' };
  }

  logAuditAction(admin.id, 'PLACEMENT_ORDER_UPDATED', 'PlacementProfile', id, { displayOrder: cleanOrder });
  revalidatePath('/');
  revalidatePath('/admin/placements');
  return { success: true };
}

export async function cleanupUnusedPlacementAssetsAction(urls: string[]) {
  await requireAdmin();
  const unique = Array.from(new Set((urls || []).filter(Boolean)));
  await Promise.all(unique.map((u) => deletePlacementAssetByUrl(u)));
  return { success: true };
}
