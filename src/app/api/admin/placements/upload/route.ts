import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { MAX_PLACEMENT_UPLOAD_BYTES, uploadPlacementImage } from '@/lib/storage/placement-storage';

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (session.user.role !== 'admin') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const kindRaw = formData.get('kind')?.toString();
    const kind = kindRaw === 'logo' ? 'logo' : kindRaw === 'candidate' ? 'candidate' : null;

    if (!kind) {
      return NextResponse.json({ error: 'Invalid upload kind.' }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Image file is required.' }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_PLACEMENT_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Image file size must be 1 MB (1,048,576 bytes) or less.' },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const uploaded = await uploadPlacementImage({
      fileBuffer: buffer,
      mimeType: file.type,
      kind,
    });

    return NextResponse.json({
      success: true,
      publicUrl: uploaded.publicUrl,
      objectPath: uploaded.objectPath,
    });
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : '';
    const isValidationError =
      rawMessage.startsWith('SVG uploads are disabled') ||
      rawMessage.startsWith('Only JPEG, PNG, and WebP') ||
      rawMessage.startsWith('Image file size must be') ||
      rawMessage.startsWith('File signature does not match');

    if (isValidationError) {
      return NextResponse.json({ error: rawMessage }, { status: 400 });
    }

    // Log diagnostic details server-side without exposing internals or secrets to the client.
    console.error('[PLACEMENT_UPLOAD_ERROR]', {
      errorName: err instanceof Error ? err.name : 'UnknownError',
      message: rawMessage.slice(0, 200),
    });

    return NextResponse.json(
      { error: 'Image upload failed. Please try again later.' },
      { status: 500 }
    );
  }
}
