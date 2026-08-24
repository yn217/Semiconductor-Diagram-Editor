import type { CadDocumentV1, EntityId, PointDto } from '@cad-v2/schema';
import type { CommandPlan, DomainCommand } from '../types';
import { affectedNets, findSymbol, replaceSymbol } from './shared';

export class MoveSymbolCommand implements DomainCommand {
  public readonly description: string;

  public constructor(
    public readonly id: string,
    public readonly moduleId: EntityId,
    public readonly symbolId: EntityId,
    public readonly position: PointDto,
  ) {
    this.description = `Move symbol ${symbolId}`;
  }

  public plan(document: CadDocumentV1): CommandPlan {
    if (!Number.isFinite(this.position.x) || !Number.isFinite(this.position.y)) {
      return { accepted: false, reasons: [{ code: 'INVALID_ARGUMENT', message: 'Position must contain finite coordinates.', entityIds: [this.symbolId] }] };
    }
    const located = findSymbol(document, this.moduleId, this.symbolId);
    if ('code' in located) return { accepted: false, reasons: [located] };
    const symbol = { ...located.symbol, position: { ...this.position } };
    return {
      accepted: true,
      document: replaceSymbol(document, located.module, symbol),
      changedEntityIds: [symbol.id],
      affectedNetIds: affectedNets(located.module, located.symbol),
      previewMetadata: {
        operation: 'move',
        from: { x: located.symbol.position.x, y: located.symbol.position.y },
        to: { x: symbol.position.x, y: symbol.position.y },
      },
    };
  }
}
