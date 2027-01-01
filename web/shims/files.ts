/**
 * Browser stand-ins for expo-file-system, expo-sharing and expo-print, limited
 * to what the admin exports use: write a file then "share" it becomes a
 * download, and a PDF becomes the browser's print window (Save as PDF).
 */
const files = new Map<string, Blob>();

export const documentDirectory = 'web:/';
export const EncodingType = { UTF8: 'utf8', Base64: 'base64' } as const;

const fromBase64 = (content: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(content);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export const writeAsStringAsync = async (uri: string, content: string, options?: { encoding?: string }) => {
  files.set(uri, new Blob([options?.encoding === EncodingType.Base64 ? fromBase64(content) : content]));
};

export const isAvailableAsync = async () => true;

export const shareAsync = async (uri: string, options?: { mimeType?: string }) => {
  const blob = files.get(uri);
  if (!blob) return; // A printed document: the print window already handled it.
  files.delete(uri);
  const url = URL.createObjectURL(new Blob([blob], { type: options?.mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = uri.split('/').pop() ?? 'fixate';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

export const printToFileAsync = ({ html }: { html: string }) =>
  new Promise<{ uri: string }>((resolve) => {
    const frame = document.createElement('iframe');
    // No allow-scripts: the document is only laid out and printed.
    frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    frame.srcdoc = html;
    frame.onload = () => {
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 60_000);
      resolve({ uri: 'printed' });
    };
    document.body.appendChild(frame);
  });
