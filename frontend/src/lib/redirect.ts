/** N'accepte que des redirections internes (pas de redirection ouverte vers un autre site). */
export function safeRedirect(value: string | null) {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}
