import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { brand } from './brand';

export const Button = ({ title, onPress, disabled, secondary }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) => (
  <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[s.button, secondary ? s.secondary : { backgroundColor: brand.primaryColor }, disabled && { opacity: 0.5 }]}>
    <Text style={[s.buttonText, secondary && { color: brand.primaryColor }]}>{title}</Text>
  </Pressable>
);
export const ErrorText = ({ error }: { error: string | null }) => (error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null);
export const Loading = () => <View style={s.center}><ActivityIndicator color={brand.primaryColor} /></View>;
export const Header = ({ title, back, right }: { title: string; back?: () => void; right?: ReactNode }) => (
  <View style={[s.header, { backgroundColor: brand.primaryColor }]}>
    {back && <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={12}><Text style={s.headerText}>‹ </Text></Pressable>}
    <Text accessibilityRole="header" style={[s.headerText, { flex: 1 }]}>{title}</Text>
    {right}
  </View>
);

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fafaf9' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 48, paddingBottom: 14 },
  headerText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  button: { borderRadius: 8, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', marginVertical: 6 },
  secondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d6d3d1' },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  error: { color: '#b91c1c', marginVertical: 8 },
  section: { fontSize: 18, fontWeight: '700', marginTop: 20, marginBottom: 8, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#e7e5e4', backgroundColor: '#fff' },
  name: { fontSize: 16, fontWeight: '600' },
  muted: { color: '#78716c', marginTop: 2 },
  input: { borderWidth: 1, borderColor: '#d6d3d1', borderRadius: 8, padding: 12, fontSize: 18, backgroundColor: '#fff', marginVertical: 8 },
  bar: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#e7e5e4', backgroundColor: '#fff' },
  qty: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pill: { borderWidth: 1, borderColor: '#d6d3d1', borderRadius: 999, paddingVertical: 6, paddingHorizontal: 14 },
});
