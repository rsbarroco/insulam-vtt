export type Facing = 0 | 1 | 2 | 3; // 0 north, 1 east, 2 south, 3 west, in map cells
export interface PictureFigure { kind: 'picture'; front: string; back?: string; scale: number; footX: number; footY: number }
export interface MadeFigure { kind: 'made'; recipe: FigureRecipe }
export type Figure = PictureFigure | MadeFigure;
export interface FigureRecipe { v: 1; parts: Record<string, string>; colours: Record<string, string> }
