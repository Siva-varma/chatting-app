import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar, Button, ErrorText, Field, Screen, Title } from '@/components/ui';
import { type Profile, removePhoto, updateName, uploadPhoto } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/session';

/** Lets the person choose a photo, and returns it as a small square JPEG. Null if they cancel. */
async function choosePhoto(): Promise<Uint8Array | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
  });
  const asset = picked.assets?.[0];
  if (!asset) return null;
  // Making a new image also drops hidden details, such as where the photo was taken.
  const image = await ImageManipulator.manipulate(asset.uri).resize({ width: 512 }).renderAsync();
  const { base64 } = await image.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.8,
    base64: true,
  });
  if (!base64) throw new Error('No image data');
  return Uint8Array.from(atob(base64.replace(/^data:.*?,/, '')), (c) => c.charCodeAt(0));
}

export default function EditProfile() {
  const { state, setProfile } = useSession();
  const profile = state.status === 'ready' ? state.profile : null;
  const [name, setName] = useState(profile?.displayName ?? '');
  const [busy, setBusy] = useState<'photo' | 'name' | null>(null);
  const [error, setError] = useState('');
  if (!profile) return null;

  async function run(what: 'photo' | 'name', action: () => Promise<Profile | null>) {
    setBusy(what);
    setError('');
    try {
      const next = await action();
      if (next) setProfile(next);
      if (next && what === 'name') router.back();
    } catch (e) {
      setError(errorMessage(e, 'That didn’t save. Please try again.'));
    }
    setBusy(null);
  }

  return (
    <Screen
      onBack={() => router.back()}
      footer={
        <Button
          label="Save"
          onPress={() => void run('name', () => updateName(name.trim()))}
          busy={busy === 'name'}
          disabled={busy !== null || !name.trim() || name.trim() === profile.displayName}
        />
      }
    >
      <Title>Edit profile</Title>
      <View style={styles.photo}>
        <Avatar person={profile} size={120} />
      </View>
      <Button
        label={profile.photoUrl ? 'Change photo' : 'Add a photo'}
        kind="secondary"
        onPress={() =>
          void run('photo', async () => {
            const photo = await choosePhoto();
            return photo && uploadPhoto(photo);
          })
        }
        busy={busy === 'photo'}
        disabled={busy !== null}
      />
      {profile.photoUrl ? (
        <Button
          label="Remove photo"
          kind="secondary"
          onPress={() => void run('photo', removePhoto)}
          disabled={busy !== null}
        />
      ) : null}
      <Field
        label="Name"
        value={name}
        onChangeText={setName}
        hint="People who find you by username see your name and photo"
        autoCapitalize="words"
        maxLength={40}
      />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}

const styles = StyleSheet.create({ photo: { alignItems: 'center', paddingVertical: 12 } });
