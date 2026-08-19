/**
 * Routing v2 ポート validator のテスト。
 *
 * assertRoutingV2PortComplete() が以下を検証する:
 * - v1 ポート: normal/minimumLead 欠落は許可 (optional)
 * - v2 ポート: normal/minimumLead 欠落は例外
 * - v2 ポート: normal が4方向のいずれでもない場合は例外
 * - v2 ポート: normal/minimumLead 両方有効な場合はパス
 *
 * @see src/core/symbols/types.ts (assertRoutingV2PortComplete)
 */

import { describe, it, expect } from 'vitest';
import { assertRoutingV2PortComplete, type ConnectionPin } from '../../src/core/symbols/types';

describe('assertRoutingV2PortComplete', () => {
  /**
   * v1 ポート（routingGeometryVersion === 1）では
   * normal/minimumLead が欠落していても例外を投げない。
   * validator の呼び出し自体が v2 ポートに限定されるため、
   * ここでは「validator が呼ばれないケース」を想定したテストではなく、
   * 型の optional 性が preserved されていることを確認する。
   *
   * 実際には validator は v2 symbol の生成経路でのみ呼ばれるが、
   * 型定義の後方互換性テストとして、v1 スタイルの pin 構造を確認。
   */
  describe('v1-style ports (optional fields)', () => {
    it('should allow normal to be missing for v1 ports (conceptually)', () => {
      // v1 ポートは validator を経由しない想定だが、
      // 型システムとしては optional を許可する
      const v1pin: ConnectionPin = {
        name: 'A',
        direction: 'input',
        side: 'left',
        at: { x: 10, y: 20 },
        // normal, minimumLead なし
      };
      // validator を呼ばない = v1 ポートの normal/minimumLead 欠落は許可される
      expect(v1pin.normal).toBeUndefined();
      expect(v1pin.minimumLead).toBeUndefined();
    });

    it('should allow minimumLead to be missing for v1 ports (conceptually)', () => {
      const v1pin: ConnectionPin = {
        name: 'B',
        direction: 'input',
        side: 'right',
        at: { x: 30, y: 40 },
        normal: { x: 1, y: 0 }, // 一方だけあってもOK (v1では無視される)
        // minimumLead なし
      };
      expect(v1pin.normal).toBeDefined();
      expect(v1pin.minimumLead).toBeUndefined();
    });
  });

  /**
   * v2 ポート: normal が未定義の場合、validator が例外を投げる。
   */
  describe('v2 ports with missing normal', () => {
    it('should throw when normal is undefined', () => {
      const v2pin: ConnectionPin = {
        name: 'SEL',
        direction: 'input',
        side: 'top',
        at: { x: 50, y: 10 },
        minimumLead: 5,
        // normal なし
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).toThrow(
        /missing 'normal' vector/
      );
    });
  });

  /**
   * v2 ポート: minimumLead が未定義の場合、validator が例外を投げる。
   */
  describe('v2 ports with missing minimumLead', () => {
    it('should throw when minimumLead is undefined', () => {
      const v2pin: ConnectionPin = {
        name: 'D',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 15 },
        normal: { x: 1, y: 0 },
        // minimumLead なし
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).toThrow(
        /missing 'minimumLead' distance/
      );
    });
  });

  /**
   * v2 ポート: normal が4方向単位ベクトルのいずれでもない場合、
   * validator が例外を投げる。
   *
   * 無効な例:
   * - (1, 1)    … 対角線
   * - (0, 0)    … 零ベクトル
   * - (0.5, 0)  … 単位ベクトルでない
   */
  describe('v2 ports with invalid normal', () => {
    it('should throw when normal is a diagonal vector (1,1)', () => {
      const v2pin: ConnectionPin = {
        name: 'X',
        direction: 'input',
        side: 'left',
        at: { x: 10, y: 20 },
        normal: { x: 1, y: 1 },
        minimumLead: 5,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).toThrow(
        /invalid 'normal' vector/
      );
    });

    it('should throw when normal is a zero vector (0,0)', () => {
      const v2pin: ConnectionPin = {
        name: 'Y',
        direction: 'output',
        side: 'right',
        at: { x: 60, y: 30 },
        normal: { x: 0, y: 0 },
        minimumLead: 5,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).toThrow(
        /invalid 'normal' vector/
      );
    });

    it('should throw when normal has non-canonical values (0.5, 0)', () => {
      const v2pin: ConnectionPin = {
        name: 'Z',
        direction: 'input',
        side: 'top',
        at: { x: 25, y: 0 },
        normal: { x: 0.5, y: 0 },
        minimumLead: 5,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).toThrow(
        /invalid 'normal' vector/
      );
    });

    it('should throw when normal has negative and positive components (-1,1)', () => {
      const v2pin: ConnectionPin = {
        name: 'W',
        direction: 'output',
        side: 'bottom',
        at: { x: 40, y: 80 },
        normal: { x: -1, y: 1 },
        minimumLead: 5,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).toThrow(
        /invalid 'normal' vector/
      );
    });
  });

  /**
   * v2 ポート: normal と minimumLead が両方有効な場合、
   * validator が例外を投げない（パスする）。
   */
  describe('v2 ports with valid normal and minimumLead', () => {
    it('should pass when normal is (-1, 0) and minimumLead is defined', () => {
      const v2pin: ConnectionPin = {
        name: 'CLK',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 50 },
        normal: { x: -1, y: 0 },
        minimumLead: 8,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).not.toThrow();
    });

    it('should pass when normal is (1, 0) and minimumLead is defined', () => {
      const v2pin: ConnectionPin = {
        name: 'Q',
        direction: 'output',
        side: 'right',
        at: { x: 100, y: 60 },
        normal: { x: 1, y: 0 },
        minimumLead: 10,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).not.toThrow();
    });

    it('should pass when normal is (0, -1) and minimumLead is defined', () => {
      const v2pin: ConnectionPin = {
        name: 'RESET',
        direction: 'input',
        side: 'top',
        at: { x: 50, y: 0 },
        normal: { x: 0, y: -1 },
        minimumLead: 6,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).not.toThrow();
    });

    it('should pass when normal is (0, 1) and minimumLead is defined', () => {
      const v2pin: ConnectionPin = {
        name: 'GND',
        direction: 'output',
        side: 'bottom',
        at: { x: 70, y: 100 },
        normal: { x: 0, y: 1 },
        minimumLead: 4,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).not.toThrow();
    });

    it('should pass with minimumLead = 0', () => {
      // minimumLead が 0 は有効（リード長なし = ポート直前で配線が変わる）
      const v2pin: ConnectionPin = {
        name: 'TEST',
        direction: 'input',
        side: 'left',
        at: { x: 5, y: 25 },
        normal: { x: -1, y: 0 },
        minimumLead: 0,
      };
      expect(() => assertRoutingV2PortComplete(v2pin)).not.toThrow();
    });
  });
});
