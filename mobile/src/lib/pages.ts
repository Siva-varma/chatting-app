import { Alert, Linking } from 'react-native';

import { API_URL } from './api';

/** Opens a page of the website in the browser. */
export async function openPage(page: 'privacy' | 'terms' | 'support'): Promise<void> {
  const url = `${API_URL}/${page}`;
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Couldn’t open the page', `You can find it at ${url}`);
  }
}
