import { Injectable } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';

export interface UploadedFileResult {
  url: string;
  publicId: string;
  originalName: string;
  bytes: number;
}

@Injectable()
export class StorageService {
  private readonly configured: boolean;

  constructor() {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    this.configured = Boolean(
      cloudName &&
        apiKey &&
        apiSecret &&
        !cloudName.startsWith('YOUR_') &&
        !apiKey.startsWith('YOUR_'),
    );

    if (this.configured) {
      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
      });
    }
  }

  async uploadTaskFile(
    tenantId: string,
    file: { originalname: string; buffer: Buffer; mimetype: string; size: number },
  ): Promise<UploadedFileResult> {
    if (!this.configured) {
      // Safe fallback when Cloudinary credentials are not set in local tests
      return {
        url: `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
        publicId: `local/${tenantId}/${Date.now()}-${file.originalname}`,
        originalName: file.originalname,
        bytes: file.size,
      };
    }

    const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: `flowforge-workflows/${tenantId}/tasks`, resource_type: 'auto' },
        (err, res) => {
          if (err || !res) return reject(err ?? new Error('Cloudinary upload failed'));
          resolve({ secure_url: res.secure_url, public_id: res.public_id });
        },
      );
      stream.end(file.buffer);
    });

    return {
      url: result.secure_url,
      publicId: result.public_id,
      originalName: file.originalname,
      bytes: file.size,
    };
  }
}
