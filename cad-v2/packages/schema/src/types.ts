export type EntityId = string;
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export interface PointDto { readonly x: number; readonly y: number }
export interface SizeDto { readonly width: number; readonly height: number }
export type PortDirection = 'input' | 'output' | 'inout';
export type PortSide = 'left' | 'right' | 'top' | 'bottom';

export interface PortDto {
  readonly id: EntityId;
  readonly name: string;
  readonly direction: PortDirection;
  readonly width: number;
  readonly owner: { readonly kind: 'module' | 'symbol'; readonly id: EntityId };
  readonly position: PointDto;
  readonly side: PortSide;
  readonly semanticAttributes?: Readonly<Record<string, JsonValue>>;
}

export interface SymbolInstanceDto {
  readonly id: EntityId;
  readonly name: string;
  readonly symbolType: string;
  readonly position: PointDto;
  readonly size: SizeDto;
  readonly rotation: 0 | 90 | 180 | 270;
  readonly portIds: readonly EntityId[];
  readonly styleOverrideId?: EntityId;
  readonly semanticAttributes?: Readonly<Record<string, JsonValue>>;
}

export interface ModuleInstanceDto {
  readonly id: EntityId;
  readonly name: string;
  readonly moduleId: EntityId;
  readonly position: PointDto;
  readonly size: SizeDto;
  readonly rotation: 0 | 90 | 180 | 270;
  readonly styleOverrideId?: EntityId;
  readonly semanticAttributes?: Readonly<Record<string, JsonValue>>;
}

export interface JunctionDto { readonly id: EntityId; readonly position: PointDto }

export interface NetDto {
  readonly id: EntityId;
  readonly name: string;
  readonly portIds: readonly EntityId[];
  readonly junctionIds: readonly EntityId[];
  readonly semanticAttributes?: Readonly<Record<string, JsonValue>>;
  readonly styleOverrideId?: EntityId;
}

export interface ConstraintDto {
  readonly id: EntityId;
  readonly kind: string;
  readonly entityIds: readonly EntityId[];
  readonly parameters: Readonly<Record<string, JsonValue>>;
}

export interface AnnotationDto {
  readonly id: EntityId;
  readonly kind: 'text' | 'note' | 'callout';
  readonly text: string;
  readonly position: PointDto;
  readonly targetEntityId?: EntityId;
  readonly styleOverrideId?: EntityId;
}

export interface StyleValuesDto {
  readonly strokeColor?: string;
  readonly fillColor?: string;
  readonly textColor?: string;
  readonly strokeWidth?: number;
  readonly fontSize?: number;
  readonly opacity?: number;
}
export interface StyleOverrideDto extends StyleValuesDto { readonly id: EntityId }
export interface DocumentStylesDto {
  readonly global?: StyleValuesDto;
  readonly symbolTypes?: Readonly<Record<string, StyleValuesDto>>;
  readonly overrides: Readonly<Record<EntityId, StyleOverrideDto>>;
}

export interface ModuleDto {
  readonly id: EntityId;
  readonly name: string;
  readonly frame: { readonly position: PointDto; readonly size: SizeDto };
  readonly ports: Readonly<Record<EntityId, PortDto>>;
  readonly symbols: Readonly<Record<EntityId, SymbolInstanceDto>>;
  readonly instances: Readonly<Record<EntityId, ModuleInstanceDto>>;
  readonly junctions: Readonly<Record<EntityId, JunctionDto>>;
  readonly nets: Readonly<Record<EntityId, NetDto>>;
  readonly constraints: Readonly<Record<EntityId, ConstraintDto>>;
  readonly annotations: Readonly<Record<EntityId, AnnotationDto>>;
  readonly semanticAttributes?: Readonly<Record<string, JsonValue>>;
}

export interface CadDocumentV1 {
  readonly formatVersion: 1;
  readonly id: EntityId;
  readonly name: string;
  readonly topModuleId: EntityId;
  readonly modules: Readonly<Record<EntityId, ModuleDto>>;
  readonly styles: DocumentStylesDto;
  readonly metadata: Readonly<Record<string, JsonValue>>;
}

export interface CadDocumentV0 {
  readonly formatVersion: 0;
  readonly id: EntityId;
  readonly name: string;
  readonly topModuleId: EntityId;
  readonly modules: Readonly<Record<EntityId, Partial<ModuleDto> & Pick<ModuleDto, 'id' | 'name' | 'frame'>>>;
  readonly styles?: DocumentStylesDto;
  readonly metadata?: Readonly<Record<string, JsonValue>>;
}

export type CurrentCadDocument = CadDocumentV1;
export type SupportedCadDocument = CadDocumentV0 | CadDocumentV1;
