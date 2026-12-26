import { describe, expect, it } from 'vitest';
import {
  createPersonaSchema,
  safeUrlSchema,
  updateProblemProgressSchema,
} from '@cloudhub/validation';

describe('Validation & Security Schemas', () => {
  it('rejects javascript: and data: URLs in safeUrlSchema', () => {
    expect(safeUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(safeUrlSchema.safeParse('data:text/html,<script>').success).toBe(false);
    expect(safeUrlSchema.safeParse('https://github.com/iti/lab1').success).toBe(true);
  });

  it('validates persona nicknames and rejects unsafe characters', () => {
    expect(createPersonaSchema.safeParse({ nickname: 'sudo_penguin' }).success).toBe(true);
    expect(createPersonaSchema.safeParse({ nickname: '<script>' }).success).toBe(false);
  });

  it('validates problem progress updates and rejects unsafe solution URLs', () => {
    expect(
      updateProblemProgressSchema.safeParse({
        status: 'SOLVED',
        solutionUrl: 'https://github.com/user/repo',
      }).success,
    ).toBe(true);
    expect(
      updateProblemProgressSchema.safeParse({
        status: 'SOLVED',
        solutionUrl: 'javascript:alert(1)',
      }).success,
    ).toBe(false);
  });
});
