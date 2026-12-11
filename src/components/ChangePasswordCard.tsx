import { FormEvent, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { apiJson } from '../api';
import type { Lang } from '../i18n';

interface ChangePasswordCardProps {
  lang: Lang;
  onSuccess: (msg: string) => void;
  onError: (err: string) => void;
}

export function ChangePasswordCard({ lang, onSuccess, onError }: ChangePasswordCardProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      onError(lang === 'fr' ? 'Le nouveau mot de passe doit contenir au moins 8 caractères.' : 'New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      onError(lang === 'fr' ? 'Les deux nouveaux mots de passe ne correspondent pas.' : 'New passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await apiJson('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onSuccess(
        lang === 'fr'
          ? 'Mot de passe mis à jour. Vos autres sessions ont été déconnectées.'
          : 'Password updated successfully. Other active sessions were signed out.'
      );
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 max-w-xl space-y-4 text-xs"
    >
      <div className="flex items-center gap-2">
        <KeyRound className="w-4 h-4 text-[#0F2942] dark:text-amber-400" />
        <h2 className="font-display text-base font-bold">
          {lang === 'fr' ? 'Sécurité du compte & Mot de passe' : 'Account Security & Change Password'}
        </h2>
      </div>
      <p className="text-slate-600 dark:text-slate-400">
        {lang === 'fr'
          ? 'Modifiez votre mot de passe à tout moment. Le changement révoque automatiquement vos autres connexions actives.'
          : 'Update your account password securely. Changing your password invalidates all other active sessions.'}
      </p>

      <div>
        <label className="block font-semibold mb-1">{lang === 'fr' ? 'Mot de passe actuel' : 'Current Password'}</label>
        <input
          type="password"
          required
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        />
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className="block font-semibold mb-1">{lang === 'fr' ? 'Nouveau mot de passe (min 8)' : 'New Password (min 8 chars)'}</label>
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
        <div>
          <label className="block font-semibold mb-1">{lang === 'fr' ? 'Confirmer le mot de passe' : 'Confirm New Password'}</label>
          <input
            type="password"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={busy}
        className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold hover:opacity-95 disabled:opacity-60"
      >
        {busy
          ? lang === 'fr'
            ? 'Mise à jour...'
            : 'Updating...'
          : lang === 'fr'
            ? 'Changer le mot de passe'
            : 'Update Password'}
      </button>
    </form>
  );
}
