document.getElementById('signin-form').addEventListener('submit', async function (event) {
  event.preventDefault();
  var button = document.getElementById('signin-button');
  var message = document.getElementById('signin-message');
  if (button.disabled) return;
  button.disabled = true;
  message.textContent = '';
  try {
    var response = await fetch('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ username: document.getElementById('username').value, password: document.getElementById('password').value })
    });
    var result = await response.json();
    if (response.ok) {
      if (window.ShopLedgerSession) window.ShopLedgerSession.announce('changed');
      window.location.replace('/');
      return;
    }
    message.className = 'err';
    message.textContent = result.error || 'Sign-in failed';
  } catch (error) {
    message.className = 'err';
    message.textContent = 'Unable to reach ShopLedger. Try again.';
  } finally { button.disabled = false; }
});
