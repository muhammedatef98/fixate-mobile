import React from 'react';
import { StyleSheet, type TextInput as TextInputType, type TextInputProps } from 'react-native';
import RNWTextInput from 'react-native-web/dist/exports/TextInput/index';
import { getAppFontFamily, getCurrentIsRTL } from '../../utils/applyFont';
import { getInputDirection } from '../../utils/rtl';

/** Brand font and reading direction for every field, as on the phone. */
const TextInput = React.forwardRef<TextInputType, TextInputProps>(function TextInput(props, ref) {
  const flat = StyleSheet.flatten(props.style) ?? {};
  const fontFamily = flat.fontFamily ?? getAppFontFamily(flat.fontWeight);
  // Before props.style, so a field that sets its own alignment or direction keeps it.
  const direction = getInputDirection(getCurrentIsRTL(), props.keyboardType);
  return <RNWTextInput ref={ref} {...props} style={[{ fontFamily }, direction, props.style]} />;
});

export default TextInput;
