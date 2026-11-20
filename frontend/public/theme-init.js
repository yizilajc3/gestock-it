// Applique le thème clair/sombre avant le rendu (évite un flash) ; fichier séparé pour une CSP stricte
try {
  var t = localStorage.getItem('gestock.theme') || 'light';
  if (t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
} catch (e) {}
