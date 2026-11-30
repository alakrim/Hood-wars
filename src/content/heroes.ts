import type { HeroDef } from '../sim/types';

/** M0 heroes. Fictional people, fictional places (design bible §9, §14). */
export const HEROES: Record<string, HeroDef> = {
  gato: {
    id: 'gato', name: 'João Victor Santos', vulgo: 'Gato', gender: 'm', age: 19, home: 'Beco da Pipa',
    stats: { mira: 4, sangueFrio: 3, disposicao: 7, agilidade: 9, malicia: 6 },
    traits: ['esquentado', 'sonhador'], momento: 'pulaLaje', level: 4,
  },
  mira: {
    id: 'mira', name: 'Raissa Oliveira', vulgo: 'Mira', gender: 'f', age: 24, home: 'Escadão',
    stats: { mira: 9, sangueFrio: 6, disposicao: 5, agilidade: 4, malicia: 6 },
    traits: ['calado', 'paiDeFamilia'], momento: 'tiroCerteiro', level: 6,
  },
  muralha: {
    id: 'muralha', name: 'Anderson Pereira', vulgo: 'Muralha', gender: 'm', age: 31, home: 'Largo da Boca',
    stats: { mira: 4, sangueFrio: 9, disposicao: 8, agilidade: 3, malicia: 5 },
    traits: ['leal'], momento: 'muralha', level: 7,
  },
  tubarao: {
    id: 'tubarao', name: 'Wesley Costa', vulgo: 'Tubarão', gender: 'm', age: 22, home: 'Caixa d\'Água',
    stats: { mira: 7, sangueFrio: 5, disposicao: 6, agilidade: 5, malicia: 4 },
    traits: ['esquentado', 'vaidoso'], momento: 'tiroCerteiro', level: 5,
  },
};
