import type { MapDef } from '../../sim/grid';

/**
 * "Uma Laje": one block of a fictional morro, M0 vertical slice.
 * Top row is uphill (y = 19). Attackers come up from the asfalto (y = 0).
 *
 * Three ways up:
 *   - the Escadão (x 5–6): wide stairs, lit by streetlights, overlooked from both sides;
 *   - the left beco (x 2 → 3): narrow, dark, winding;
 *   - the right beco (x 11): long and straight, ends at a ladder to the lajes over the Ponto.
 * Crias can also go laje-a-laje.
 *
 * Legend: see src/sim/grid.ts.
 */
export const UMA_LAJE: MapDef = {
  id: 'uma-laje',
  name: 'Largo da Boca',
  rows: [
    '~223.222322~~~', // 19  level 4
    '~23H.2233T21~~', // 18
    '~221.LPP.121~~', // 17
    '~21...PPw12H1~', // 16
    '~12=.==w121=2~', // 15
    '~21.2.L.231.1~', // 14  level 3
    '~12H2..w122H2~', // 13
    '~23.1..12T2.1~', // 12
    '~22=2==2121=2~', // 11
    '~12.1..L213.1~', // 10  level 2
    '~2..2..w122.2~', //  9
    '~1.21..1212.3~', //  8
    '~2=12==2121=2~', //  7
    '~1.21.L1212.1~', //  6  level 1
    '~2.12..w121H2~', //  5
    '~1H21..1212H1~', //  4
    '~1=11==1121=1~', //  3
    '~..1....1H...~', //  2  level 0 (asfalto edge)
    '~....L....L..~', //  1
    '~............~', //  0
  ],
  bands: [
    [0, 2, 0],
    [3, 6, 1],
    [7, 10, 2],
    [11, 14, 3],
    [15, 19, 4],
  ],
  atkDeployMaxY: 4,
  defDeployMinY: 11,
  defExits: [[4, 19], [4, 18]],
  atkSpawn: [[6, 0], [3, 0], [10, 0]],
  defSpawn: [[4, 18], [4, 19]],
};
