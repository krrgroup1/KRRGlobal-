/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { apiJson, setActiveSchoolOverride, setAuthToken } from './api';
import { AdminDashboard } from './components/AdminDashboard';
import { ParentPortal } from './components/ParentPortal';
import { PublicPortal } from './components/PublicPortal';
import { StudentPortal } from './components/StudentPortal';
import { TeacherPortal } from './components/TeacherPortal';
import type { Lang } from './i18n';
import type { School, User } from './types';

export default function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [hasBootstrapPasscodeEnv, setHasBootstrapPasscodeEnv] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [school, setSchool] = useState<School | null>(null);

  const params = new URLSearchParams(window.location.search);
  const initialVerifyCode = params.get('verify') || undefined;
  const initialSchoolSlug = params.get('school') || undefined;
  const initialPageSlug = params.get('page') || undefined;
  const initialView = params.get('view') || undefined;
  const initialResetToken = params.get('reset_token') || undefined;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.content = user ? 'noindex, nofollow' : 'index, follow';
  }, [user]);

  useEffect(() => {
    if (school) {
      document.title = school.seo_title ? school.seo_title : `${school.name} — KRR GLOBAL`;
      if (school.favicon_url) {
        let iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
        if (!iconLink) {
          iconLink = document.createElement('link');
          iconLink.rel = 'icon';
          document.head.appendChild(iconLink);
        }
        iconLink.href = school.favicon_url;
      }
    }
  }, [school]);

  useEffect(() => {
    apiJson<{ needsSetup: boolean; hasBootstrapPasscodeEnv: boolean }>('/api/auth/bootstrap-status')
      .then((res) => {
        setNeedsSetup(res.needsSetup);
        setHasBootstrapPasscodeEnv(res.hasBootstrapPasscodeEnv);
      })
      .catch(() => {
        // ignore initial status fetch error
      });
  }, []);

  async function handleLogout() {
    try {
      await apiJson('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout error
    }
    setAuthToken(null);
    setActiveSchoolOverride(null);
    setUser(null);
    setSchool(null);
  }

  function handleAuthenticated(authUser: User, authSchool: School | null) {
    setUser(authUser);
    setSchool(authSchool);
    setNeedsSetup(false);
    if (authUser.language === 'fr' || authUser.language === 'en') {
      setLang(authUser.language);
    }
  }

  if (!user) {
    return (
      <PublicPortal
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        needsSetup={needsSetup}
        hasBootstrapPasscodeEnv={hasBootstrapPasscodeEnv}
        initialVerifyCode={initialVerifyCode}
        initialSchoolSlug={initialSchoolSlug}
        initialPageSlug={initialPageSlug}
        initialView={initialView}
        initialResetToken={initialResetToken}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (user.role === 'teacher' && school) {
    return (
      <TeacherPortal
        user={user}
        school={school}
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onLogout={handleLogout}
      />
    );
  }

  if (user.role === 'student' && school) {
    return (
      <StudentPortal
        user={user}
        school={school}
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onLogout={handleLogout}
      />
    );
  }

  if (user.role === 'parent' && school) {
    return (
      <ParentPortal
        user={user}
        school={school}
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <AdminDashboard
      user={user}
      initialSchool={school}
      lang={lang}
      onChangeLang={setLang}
      theme={theme}
      onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      onLogout={handleLogout}
    />
  );
}
