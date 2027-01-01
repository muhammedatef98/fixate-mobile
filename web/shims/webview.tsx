import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Browser stand-in for react-native-webview (maps, invoice and warranty
 * previews). The frame is sandboxed without same-origin access, so what runs
 * inside it can never read the admin session. Scripts run only if asked for.
 */
interface Props {
  source: { html: string };
  javaScriptEnabled?: boolean;
  onMessage?: (e: { nativeEvent: { data: string } }) => void;
  style?: StyleProp<ViewStyle>;
}

const BRIDGE = `<script>
window.ReactNativeWebView={postMessage:function(d){parent.postMessage({fixateFrame:d},'*')}};
addEventListener('message',function(e){if(e.source===parent&&typeof e.data==='string'){(0,eval)(e.data)}});
</script>`;

export const WebView = forwardRef(function WebView({ source, javaScriptEnabled = true, onMessage, style }: Props, ref) {
  const frame = useRef<HTMLIFrameElement>(null);
  const isLoaded = useRef(false);
  const pending = useRef<string[]>([]);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  const html = useMemo(
    () => (javaScriptEnabled ? source.html.replace('<head>', `<head>${BRIDGE}`) : source.html),
    [source.html, javaScriptEnabled],
  );

  useImperativeHandle(ref, () => ({
    injectJavaScript: (code: string) => {
      if (isLoaded.current) frame.current?.contentWindow?.postMessage(code, '*');
      else pending.current.push(code);
    },
  }));

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || typeof e.data?.fixateFrame !== 'string') return;
      handler.current?.({ nativeEvent: { data: e.data.fixateFrame } });
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  return (
    <iframe
      ref={frame}
      title="Fixate"
      srcDoc={html}
      sandbox={javaScriptEnabled ? 'allow-scripts' : ''}
      onLoad={() => {
        isLoaded.current = true;
        pending.current.splice(0).forEach((code) => frame.current?.contentWindow?.postMessage(code, '*'));
      }}
      style={{ border: 0, width: '100%', height: '100%', flex: 1, ...(StyleSheet.flatten(style) as object) }}
    />
  );
});

export default WebView;
