import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './session';

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });

/** Asks for permission and registers the device's FCM or APNs token with the API (LLD 6.4). Quietly does nothing when refused. */
export async function registerPush() {
  if (Platform.OS === 'web' || !Device.isDevice) return;
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('orders', { name: 'Order updates', importance: Notifications.AndroidImportance.HIGH });
  const perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return;
  const { data } = await Notifications.getDevicePushTokenAsync();
  await api.POST('/v1/store/me/devices', { body: { token: String(data), platform: Platform.OS === 'ios' ? 'ios' : 'android' } });
}
