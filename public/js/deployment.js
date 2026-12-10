(function () {
  fetch('/api/deployment', {credentials: 'same-origin'})
    .then(function (response) { return response.ok ? response.json() : null; })
    .then(function (config) {
      var notice = document.getElementById('demo-notice');
      if (notice && config && config.demo === true) notice.hidden = false;
    }).catch(function () {});
})();
