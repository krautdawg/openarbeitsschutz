const LONGEST = 2000;

/**
 * A photo as a JPEG of at most 2000 px, upright and without the data block of the camera (place, device). Everything that is
 * no photo, and a photo this browser cannot read, goes through as it is: the server checks type and place again.
 */
export async function scalePhoto(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return file;
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!img) return file;
  const k = Math.min(1, LONGEST / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  const g = canvas.getContext('2d')!;
  // A transparent PNG would turn black as a JPEG.
  g.fillStyle = 'white';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  return blob ? new File([blob], `${file.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' }) : file;
}
