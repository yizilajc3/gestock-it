import { describe, expect, it } from 'vitest';
import { passwordPolicy } from './validation';
import { safeRedirect } from './redirect';

describe('Redirection après connexion', () => {
  it('accepte uniquement les chemins internes (pas de redirection ouverte)', () => {
    expect(safeRedirect('/articles?etat=RUPTURE')).toBe('/articles?etat=RUPTURE');
    for (const v of ['https://pirate.example', '//pirate.example/x', 'javascript:alert(1)', '', null]) {
      expect(safeRedirect(v)).toBe('/');
    }
  });
});

describe('Politique de mot de passe (identique à l’API)', () => {
  it('exige 10 caractères, une majuscule, une minuscule et un chiffre', () => {
    expect(passwordPolicy.safeParse('Gestock2026').success).toBe(true);
    for (const weak of ['court1A', 'toutminuscule1', 'TOUTMAJUSCULE1', 'SansChiffreXyz']) {
      expect(passwordPolicy.safeParse(weak).success, weak).toBe(false);
    }
  });
});
