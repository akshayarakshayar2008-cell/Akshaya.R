document.addEventListener('DOMContentLoaded', () => {
  const i18n = window.GirlSafeI18n;
  const api = window.GirlSafeApi;

  i18n.setLang(i18n.getLang());

  const langBtn = document.getElementById('loginLangToggle');
  const loginForm = document.getElementById('loginForm');
  const usernameInput = document.getElementById('usernameInput');
  const passwordInput = document.getElementById('passwordInput');
  const loginError = document.getElementById('loginError');
  const submitBtn = document.getElementById('loginSubmitBtn');
  const fillDemoBtn = document.getElementById('fillDemoBtn');

  langBtn.addEventListener('click', () => {
    i18n.toggleLang();
  });

  fillDemoBtn.addEventListener('click', () => {
    usernameInput.value = 'admin';
    passwordInput.value = 'Girlsafe@2026';
    loginError.classList.add('hidden');
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    if (!username || !password) {
      loginError.textContent = i18n.t('loginErrorDefault');
      loginError.classList.remove('hidden');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = i18n.t('loggingIn');

    try {
      await api.request('/api/auth/login', {
        method: 'POST',
        skipAuthRedirect: true,
        body: { username, password }
      });
      window.location.href = '/';
    } catch (err) {
      loginError.textContent = err.message || i18n.t('loginErrorDefault');
      loginError.classList.remove('hidden');
      submitBtn.disabled = false;
      submitBtn.textContent = i18n.t('loginButton');
    }
  });
});
