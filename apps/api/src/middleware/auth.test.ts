import { describe, expect, it } from 'vitest';
import { AuthorizationError } from '@open-sunsama/utils';
import { assertOAuthRouteAllowed } from './auth.js';

describe('assertOAuthRouteAllowed', () => {
  it('allows OAuth tokens to read and write /projects with tasks scopes', () => {
    expect(() => assertOAuthRouteAllowed('GET', '/projects', ['tasks:read'])).not.toThrow();
    expect(() => assertOAuthRouteAllowed('HEAD', '/projects', ['tasks:read'])).not.toThrow();
    expect(() => assertOAuthRouteAllowed('POST', '/projects', ['tasks:write'])).not.toThrow();
    expect(() =>
      assertOAuthRouteAllowed('PATCH', '/projects/123e4567-e89b-12d3-a456-426614174000', [
        'tasks:write',
      ])
    ).not.toThrow();
    expect(() =>
      assertOAuthRouteAllowed('DELETE', '/projects/123e4567-e89b-12d3-a456-426614174000', [
        'tasks:write',
      ])
    ).not.toThrow();
    expect(() =>
      assertOAuthRouteAllowed('POST', '/projects/reorder', ['tasks:write'])
    ).not.toThrow();
  });

  it('rejects /projects calls when required scope is missing', () => {
    expect(() => assertOAuthRouteAllowed('GET', '/projects', ['time-blocks:read'])).toThrow(
      AuthorizationError
    );
    expect(() => assertOAuthRouteAllowed('POST', '/projects', ['tasks:read'])).toThrow(
      /tasks:write/
    );
    expect(() =>
      assertOAuthRouteAllowed('DELETE', '/projects/123e4567-e89b-12d3-a456-426614174000', [
        'tasks:read',
      ])
    ).toThrow(/tasks:write/);
  });

  it('does not match lookalike paths outside /projects', () => {
    expect(() =>
      assertOAuthRouteAllowed('GET', '/projects-admin', ['tasks:read', 'tasks:write'])
    ).toThrow(/This connector token can only be used through the MCP server/);
  });

  it('keeps non-MCP routes off-limits for OAuth connector tokens', () => {
    const allScopes = [
      'tasks:read',
      'tasks:write',
      'time-blocks:read',
      'time-blocks:write',
      'calendar:read',
      'ideas:read',
      'ideas:write',
      'user:read',
      'user:write',
    ];
    for (const path of ['/api-keys', '/uploads', '/calendars', '/notifications', '/auth/login']) {
      expect(() => assertOAuthRouteAllowed('GET', path, allScopes)).toThrow(
        /This connector token can only be used through the MCP server/
      );
    }
  });

  it('keeps read-only MCP resources read-only', () => {
    expect(() => assertOAuthRouteAllowed('GET', '/calendar-events', ['calendar:read'])).not.toThrow();
    expect(() => assertOAuthRouteAllowed('POST', '/calendar-events', ['calendar:read'])).toThrow(
      /can only read this resource/
    );
    expect(() => assertOAuthRouteAllowed('GET', '/work-sessions', ['tasks:read'])).not.toThrow();
    expect(() => assertOAuthRouteAllowed('POST', '/work-sessions', ['tasks:write'])).toThrow(
      /can only read this resource/
    );
  });
});
