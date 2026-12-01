import { InputAccessoryView, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocale } from '../lib/locale';
import { theme } from '../lib/theme';

export const KEYBOARD_DISMISS_ACCESSORY_ID = 'dishguru-keyboard-dismiss';

export default function KeyboardDismissAccessory() {
  const { isRTL } = useLocale();

  if (Platform.OS !== 'ios') return null;

  return (
    <InputAccessoryView nativeID={KEYBOARD_DISMISS_ACCESSORY_ID}>
      <View style={styles.toolbar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isRTL ? 'סגירת המקלדת' : 'Close keyboard'}
          hitSlop={8}
          onPress={Keyboard.dismiss}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
        >
          <Text style={styles.buttonText}>{isRTL ? 'סיום' : 'Done'}</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: '#FFFDFC',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.colors.border,
  },
  button: {
    minWidth: 64,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: theme.colors.accent,
  },
  buttonPressed: {
    opacity: 0.75,
  },
  buttonText: {
    color: theme.colors.white,
    fontFamily: 'Heebo_700Bold',
    fontSize: 15,
  },
});
