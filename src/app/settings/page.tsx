import { redirect } from 'next/navigation';

/** Settings has no top-level content of its own — land on Profile. */
export default function SettingsIndexPage() {
  redirect('/settings/profile');
}
