import type { CadDocumentV1, EntityId, SizeDto } from '@cad-v2/schema';
import type { CommandPlan, DomainCommand } from '../types';
import { affectedNets, findSymbol, replaceSymbol } from './shared';

export class ResizeSymbolCommand implements DomainCommand {
  public readonly description: string;

  public constructor(
    public readonly id: string,
    public readonly moduleId: EntityId,
    public readonly symbolId: EntityId,
    public readonly size: SizeDto,
  ) {
    this.description = `Resize symbol ${symbolId}`;
  }

  public plan(document: CadDocumentV1): CommandPlan {
    if (!Number.isFinite(this.size.width) || !Number.isFinite(this.size.height) || this.size.width <= 0 || this.size.height <= 0) {
      return { accepted: false, reasons: [{ code: 'INVALID_ARGUMENT', message: 'Size must be positive and finite.', entityIds: [this.symbolId] }] };
    }
    const located = findSymbol(document, this.moduleId, this.symbolId);
    if ('code' in located) return { accepted: false, reasons: [located] };
    const symbol = { ...located.symbol, size: { ...this.size } };
    return {
      accepted: true,
      document: replaceSymbol(document, located.module, symbol),
      changedEntityIds: [symbol.id],
      affectedNetIds: affectedNets(located.module, located.symbol),
      previewMetadata: {
        operation: 'resize',
        from: { width: located.symbol.size.width, height: located.symbol.size.height },
        to: { width: symbol.size.width, height: symbol.size.height },
      },
    };
  }
}
