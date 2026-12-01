import * as ImageManipulator from 'expo-image-manipulator';
import { Buffer } from 'buffer';
import { supabase } from './supabase';

const DISH_BUCKET = 'dish-images';
const ORIGINAL_WIDTH = 1200;
const THUMBNAIL_WIDTH = 480;

const base64ToBytes = (value: string) => {
  const binary = globalThis.atob
    ? globalThis.atob(value)
    : Buffer.from(value, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

const processJpeg = async (uri: string, width: number, compress: number) => {
  const result = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width } }],
    {
      compress,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    }
  );
  if (!result.base64) throw new Error('Image optimization failed.');
  return base64ToBytes(result.base64);
};

export const getDishThumbnailPath = (imagePath: string | null | undefined) => {
  if (!imagePath?.includes('/optimized/')) return null;
  return imagePath.replace('/optimized/', '/thumbnails/');
};

export const uploadOptimizedDishImage = async (
  userId: string,
  sourceUri: string,
  objectKey: string
) => {
  const safeKey = objectKey.replace(/[^a-zA-Z0-9_-]/g, '-');
  const imagePath = `${userId}/optimized/${safeKey}.jpg`;
  const thumbnailPath = `${userId}/thumbnails/${safeKey}.jpg`;
  const [originalBytes, thumbnailBytes] = await Promise.all([
    processJpeg(sourceUri, ORIGINAL_WIDTH, 0.82),
    processJpeg(sourceUri, THUMBNAIL_WIDTH, 0.72),
  ]);

  const originalUpload = await supabase.storage.from(DISH_BUCKET).upload(imagePath, originalBytes, {
    contentType: 'image/jpeg',
    cacheControl: '31536000',
    upsert: true,
  });
  if (originalUpload.error) throw originalUpload.error;

  const thumbnailUpload = await supabase.storage
    .from(DISH_BUCKET)
    .upload(thumbnailPath, thumbnailBytes, {
      contentType: 'image/jpeg',
      cacheControl: '31536000',
      upsert: true,
    });
  if (thumbnailUpload.error) {
    void supabase.storage.from(DISH_BUCKET).remove([imagePath]);
    throw thumbnailUpload.error;
  }

  const { data } = supabase.storage.from(DISH_BUCKET).getPublicUrl(imagePath);
  return {
    imageUrl: data?.publicUrl ?? null,
    imagePath,
    thumbnailPath,
  };
};

export const removeDishImageObjects = async (imagePath: string | null | undefined) => {
  if (!imagePath) return;
  const thumbnailPath = getDishThumbnailPath(imagePath);
  const paths = thumbnailPath ? [imagePath, thumbnailPath] : [imagePath];
  const { error } = await supabase.storage.from(DISH_BUCKET).remove(paths);
  if (error) throw error;
};
