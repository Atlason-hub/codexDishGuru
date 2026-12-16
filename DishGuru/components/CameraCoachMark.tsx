import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  locale: 'he' | 'en';
  onDismiss: () => void;
  onCameraPress: () => void;
};

export default function CameraCoachMark({ locale, onDismiss, onCameraPress }: Props) {
  const opacity = useRef(new Animated.Value(0)).current;
  const cameraScale = useRef(new Animated.Value(1)).current;
  const isHebrew = locale === 'he';

  useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [opacity]);

  useEffect(() => {
    const beat = (toValue: number, duration: number) => Animated.timing(cameraScale, {
      toValue,
      duration,
      useNativeDriver: true,
    });
    const animation = Animated.loop(Animated.sequence([
      beat(1.11, 170),
      beat(1, 180),
      beat(1.07, 150),
      beat(1, 240),
      Animated.delay(1100),
    ]));
    animation.start();
    return () => animation.stop();
  }, [cameraScale]);

  return (
    <Animated.View style={[styles.overlay, { opacity }]}>
      <Pressable
        accessibilityLabel={isHebrew ? 'סגור הדרכה' : 'Close tip'}
        style={StyleSheet.absoluteFill}
        onPress={onDismiss}
      />
      <View style={styles.card} pointerEvents="box-none">
        <Text style={[styles.title, !isHebrew && styles.ltrText]}>
          {isHebrew ? 'המשלוח הגיע? צלמו אותו!' : 'Lunch is here? Snap it!'}
        </Text>
        <Text style={[styles.body, !isHebrew && styles.ltrText]}>
          {isHebrew ? (
            <>לחצו על המצלמה, שייכו <Text style={styles.bold}>מסעדה ומנה</Text>, ושתפו את המשרד.</>
          ) : (
            'Tap the camera, tag the spot & dish, and share with the office.'
          )}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={onDismiss}
          style={({ pressed }) => [styles.dismissButton, pressed && styles.pressed]}
        >
          <Text style={styles.dismissText}>{isHebrew ? 'הבנתי' : 'Got it'}</Text>
        </Pressable>
      </View>
      <Animated.View style={[styles.cameraButton, { transform: [{ scale: cameraScale }] }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isHebrew ? 'צלם מנה' : 'Photograph a dish'}
          onPress={onCameraPress}
          style={({ pressed }) => [styles.cameraPressable, pressed && styles.pressed]}
        >
          <Ionicons name="camera" size={38} color="#FFFFFF" />
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 20,
    backgroundColor: 'rgba(42, 22, 12, 0.42)',
  },
  card: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 196,
    padding: 19,
    borderRadius: 22,
    backgroundColor: '#FFF9F2',
    borderWidth: 1,
    borderColor: '#E9D8C7',
    shadowColor: '#3A1D10',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 8,
  },
  title: {
    color: '#7A2D10',
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  body: {
    color: '#6F5143',
    fontSize: 15,
    lineHeight: 23,
    marginTop: 7,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  ltrText: {
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  bold: {
    fontWeight: '700',
  },
  dismissButton: {
    alignSelf: 'flex-start',
    marginTop: 15,
    paddingHorizontal: 19,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#C85A32',
  },
  dismissText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  cameraButton: {
    position: 'absolute',
    right: 18,
    bottom: 94,
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#C85A32',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#FFF9F2',
    shadowColor: '#000000',
    shadowOpacity: 0.26,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  cameraPressable: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.84 },
});
