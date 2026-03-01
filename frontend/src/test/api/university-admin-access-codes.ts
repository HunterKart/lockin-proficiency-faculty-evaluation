import type { HttpHandler } from 'msw'
import { http, HttpResponse } from 'msw'

import { getTestApiBase } from '@/test/api'
import type {
  AccessCodeAuditAction,
  AccessCodeAuditActorType,
  AccessCodeAuditLogEntry,
  AccessCodeDetail,
  AccessCodeListItem,
  AccessCodeRole,
  AccessCodeStatus,
} from '@/api/university-admin/access-codes'

const API_BASE_URL = `${getTestApiBase()}/api/v1/university-admin/registration/access-codes`
const REVOKE_CONFIRMATION_PHRASE = 'Revoke Access Code'
const ARCHIVE_CONFIRMATION_PHRASE = 'Archive Access Code'

type MockCode = AccessCodeDetail
type MockAudit = AccessCodeAuditLogEntry
type MockPreviewReservation = {
  reservationId: string
  code: string
  role: AccessCodeRole
  usesLimit: number | null
  expiresAt: string | null
  expiresAtEpochMs: number
}

let nextCodeId = 100
let nextAuditId = 1000
let mockCodes: MockCode[] = []
let mockAuditEntriesByCode: Record<number, MockAudit[]> = {}
let mockPreviewReservations: Record<string, MockPreviewReservation> = {}

function nowIso(): string {
  return new Date().toISOString()
}

function withDaysFromNow(days: number): string {
  const now = new Date()
  now.setDate(now.getDate() + days)
  return now.toISOString()
}

function isFutureIso(value: string): boolean {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return false
  return parsed.getTime() > Date.now()
}

function roleLabel(role: AccessCodeRole): string {
  switch (role) {
    case 'student':
      return 'Student'
    case 'faculty':
      return 'Faculty'
    case 'department_head':
      return 'Department Head'
    default:
      return role
  }
}

function roleToken(role: AccessCodeRole): string {
  return role === 'faculty' ? 'FAC' : role === 'department_head' ? 'DH' : 'STU'
}

function buildDefaultCodes(): MockCode[] {
  return [
    {
      id: 1,
      code: 'UCLM-STU-9A2K4M7P',
      role: 'student',
      status: 'active',
      usesCurrent: 10,
      usesLimit: 100,
      expiresAt: withDaysFromNow(30),
      createdAt: withDaysFromNow(-7),
      updatedAt: withDaysFromNow(-3),
      archivedAt: null,
      restoreUntil: null,
      version: 3,
      createdBy: { id: 11, fullName: 'Ava Admin' },
      updatedBy: { id: 11, fullName: 'Ava Admin' },
    },
    {
      id: 2,
      code: 'UCLM-FAC-H8N4J2Q1',
      role: 'faculty',
      status: 'used',
      usesCurrent: 1,
      usesLimit: 1,
      expiresAt: withDaysFromNow(90),
      createdAt: withDaysFromNow(-20),
      updatedAt: withDaysFromNow(-12),
      archivedAt: null,
      restoreUntil: null,
      version: 4,
      createdBy: null,
      updatedBy: { id: 11, fullName: 'Ava Admin' },
    },
    {
      id: 3,
      code: 'UCLM-DH-K3Q7W8XZ',
      role: 'department_head',
      status: 'revoked',
      usesCurrent: 0,
      usesLimit: 10,
      expiresAt: withDaysFromNow(14),
      createdAt: withDaysFromNow(-10),
      updatedAt: withDaysFromNow(-2),
      archivedAt: withDaysFromNow(-1),
      restoreUntil: withDaysFromNow(6),
      version: 2,
      createdBy: { id: 11, fullName: 'Ava Admin' },
      updatedBy: { id: 12, fullName: 'Noah Admin' },
    },
  ]
}

function buildDefaultAudit(): Record<number, MockAudit[]> {
  const timestamp = nowIso()
  return {
    1: [
      {
        id: 1,
        action: 'ACCESS_CODE_CREATED',
        title: 'Access code created',
        description: 'A new access code was generated.',
        timestamp,
        actorType: 'admin',
        actorUser: { id: 11, fullName: 'Ava Admin' },
      },
      {
        id: 2,
        action: 'ACCESS_CODE_UPDATED',
        title: 'Access code updated',
        description: 'Access code configuration was updated.',
        timestamp,
        actorType: 'admin',
        actorUser: { id: 11, fullName: 'Ava Admin' },
      },
    ],
    2: [
      {
        id: 3,
        action: 'ACCESS_CODE_MAX_USAGE_REACHED',
        title: 'Access code max usage reached',
        description: 'The access code reached its usage limit and became terminal.',
        timestamp,
        actorType: 'system',
        actorUser: null,
      },
    ],
    3: [
      {
        id: 4,
        action: 'ACCESS_CODE_REVOKED',
        title: 'Access code revoked',
        description: 'The access code was revoked and is no longer redeemable.',
        timestamp,
        actorType: 'admin',
        actorUser: { id: 12, fullName: 'Noah Admin' },
      },
      {
        id: 5,
        action: 'ACCESS_CODE_ARCHIVED',
        title: 'Access code archived',
        description: 'The terminal access code was archived.',
        timestamp,
        actorType: 'admin',
        actorUser: { id: 12, fullName: 'Noah Admin' },
      },
    ],
  }
}

export function resetUniversityAdminAccessCodesState(): void {
  mockCodes = buildDefaultCodes()
  mockAuditEntriesByCode = buildDefaultAudit()
  mockPreviewReservations = {}
  nextCodeId = 100
  nextAuditId = 1000
}

function pushAudit(
  codeId: number,
  action: AccessCodeAuditAction,
  title: string,
  description: string,
  actorType: AccessCodeAuditActorType,
  actorUser: MockAudit['actorUser'] = null,
): void {
  const list = mockAuditEntriesByCode[codeId] ?? []
  list.unshift({
    id: nextAuditId++,
    action,
    title,
    description,
    timestamp: nowIso(),
    actorType,
    actorUser,
  })
  mockAuditEntriesByCode[codeId] = list
}

function codeToListItem(code: MockCode): AccessCodeListItem {
  return {
    id: code.id,
    code: code.code,
    role: code.role,
    status: code.status,
    usesCurrent: code.usesCurrent,
    usesLimit: code.usesLimit,
    expiresAt: code.expiresAt,
    createdAt: code.createdAt,
    updatedAt: code.updatedAt,
    archivedAt: code.archivedAt,
    restoreUntil: code.restoreUntil,
    version: code.version,
  }
}

function statusRank(status: AccessCodeStatus): number {
  switch (status) {
    case 'active':
      return 1
    case 'used':
      return 2
    case 'expired':
      return 3
    case 'revoked':
      return 4
    default:
      return 5
  }
}

function filterSmartSearch(code: MockCode, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return true
  return tokens.every((token) => {
    const role = roleLabel(code.role).toLowerCase()
    const status = code.status.toLowerCase()
    const normalizedStatus = token === 'inactive' || token === 'deactivated' ? 'revoked' : token
    return (
      code.code.toLowerCase().includes(token) ||
      role.includes(token) ||
      status.includes(normalizedStatus)
    )
  })
}

function listSummary(codes: MockCode[]) {
  return {
    totalGenerated: codes.length,
    active: codes.filter((item) => item.status === 'active').length,
    used: codes.filter((item) => item.status === 'used').length,
    expired: codes.filter((item) => item.status === 'expired').length,
    revoked: codes.filter((item) => item.status === 'revoked').length,
  }
}

function findCode(id: number): MockCode | undefined {
  return mockCodes.find((code) => code.id === id)
}

export function getUniversityAdminAccessCodeHandlers(): HttpHandler[] {
  return [
    http.get(API_BASE_URL, ({ request }) => {
      const url = new URL(request.url)
      const requestedTab = (url.searchParams.get('tab') ?? 'operational').toLowerCase()
      const tab =
        requestedTab === 'all'
          ? 'operational'
          : requestedTab === 'terminal'
            ? 'closed'
            : requestedTab
      const includeArchived =
        (url.searchParams.get('includeArchived') ?? '').toLowerCase() === 'true'
      const role = (url.searchParams.get('role') ?? 'all').toLowerCase()
      const status = (url.searchParams.get('status') ?? 'all').toLowerCase()
      const q = url.searchParams.get('q') ?? ''
      const page = Math.max(1, Number(url.searchParams.get('page') ?? '1'))
      const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get('pageSize') ?? '25')))

      const nonArchivedCodes = mockCodes.filter((item) => item.archivedAt == null)
      const summary =
        tab === 'operational' && includeArchived && status === 'all'
          ? listSummary(mockCodes)
          : listSummary(nonArchivedCodes)

      let filtered = [...mockCodes]
      if (tab === 'operational') {
        if (!includeArchived) {
          filtered = filtered.filter((item) => item.archivedAt == null)
        }
      }
      if (tab === 'active') {
        filtered = filtered.filter((item) => item.archivedAt == null && item.status === 'active')
      }
      if (tab === 'closed') {
        filtered = filtered.filter((item) => item.archivedAt == null && item.status !== 'active')
      }
      if (tab === 'archived') {
        filtered = filtered.filter((item) => item.archivedAt != null)
      }
      if (role !== 'all') {
        filtered = filtered.filter((item) => item.role === role)
      }
      if (status !== 'all') {
        const normalizedStatus = status === 'inactive' ? 'revoked' : status
        filtered = filtered.filter((item) => item.status === normalizedStatus)
      }
      if (q.trim().length > 0) {
        filtered = filtered.filter((item) => filterSmartSearch(item, q))
      }

      filtered.sort((a, b) => {
        const rankDiff = statusRank(a.status) - statusRank(b.status)
        if (rankDiff !== 0) return rankDiff
        const createdDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        if (createdDiff !== 0) return createdDiff
        return b.id - a.id
      })

      const totalItems = filtered.length
      const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize)
      const offset = (page - 1) * pageSize
      const data = filtered.slice(offset, offset + pageSize).map(codeToListItem)

      return HttpResponse.json(
        {
          summary,
          data,
          pagination: {
            page,
            pageSize,
            totalItems,
            totalPages,
          },
        },
        { status: 200 },
      )
    }),
    http.post(`${API_BASE_URL}/preview`, async ({ request }) => {
      const payload = (await request.json()) as {
        role?: AccessCodeRole
        usesLimit?: number | null
        expiresAt?: string | null
      }
      if (!payload.role) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_ROLE_INVALID', message: 'Invalid role selection.' },
            requestId: 'req-test',
          },
          { status: 400 },
        )
      }
      if (payload.usesLimit != null && payload.usesLimit < 1) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_LIMIT_INVALID',
              message: 'Usage limit must be at least 1.',
            },
            requestId: 'req-test',
          },
          { status: 422 },
        )
      }
      if (payload.expiresAt != null && !isFutureIso(payload.expiresAt)) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_EXPIRY_INVALID',
              message: 'Expiry date must be in the future.',
            },
            requestId: 'req-test',
          },
          { status: 400 },
        )
      }

      const reservationId = `preview-${Math.random().toString(36).slice(2, 12)}`
      const code = `UCLM-${roleToken(payload.role)}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`
      const expiresInSeconds = 600
      const reservation: MockPreviewReservation = {
        reservationId,
        code,
        role: payload.role,
        usesLimit: payload.usesLimit ?? null,
        expiresAt: payload.expiresAt ?? null,
        expiresAtEpochMs: Date.now() + expiresInSeconds * 1000,
      }
      mockPreviewReservations[reservationId] = reservation

      return HttpResponse.json(
        {
          reservationId: reservation.reservationId,
          code: reservation.code,
          role: reservation.role,
          usesLimit: reservation.usesLimit,
          expiresAt: reservation.expiresAt,
          expiresInSeconds,
        },
        { status: 200 },
      )
    }),
    http.post(`${API_BASE_URL}/confirm`, async ({ request }) => {
      const payload = (await request.json()) as { reservationId?: string }
      const reservationId = payload.reservationId?.trim() ?? ''
      if (!reservationId) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_PREVIEW_EXPIRED',
              message: 'Access-code preview expired. Generate a new preview and confirm again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      const reservation = mockPreviewReservations[reservationId]
      if (!reservation || Date.now() > reservation.expiresAtEpochMs) {
        delete mockPreviewReservations[reservationId]
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_PREVIEW_EXPIRED',
              message: 'Access-code preview expired. Generate a new preview and confirm again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      if (reservation.expiresAt != null && !isFutureIso(reservation.expiresAt)) {
        delete mockPreviewReservations[reservationId]
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_EXPIRY_INVALID',
              message: 'Expiry date must be in the future.',
            },
            requestId: 'req-test',
          },
          { status: 400 },
        )
      }

      const createdAt = nowIso()
      const created: MockCode = {
        id: nextCodeId++,
        code: reservation.code,
        role: reservation.role,
        status: 'active',
        usesCurrent: 0,
        usesLimit: reservation.usesLimit,
        expiresAt: reservation.expiresAt,
        createdAt,
        updatedAt: createdAt,
        archivedAt: null,
        restoreUntil: null,
        version: 1,
        createdBy: { id: 11, fullName: 'Ava Admin' },
        updatedBy: { id: 11, fullName: 'Ava Admin' },
      }
      delete mockPreviewReservations[reservationId]
      mockCodes.unshift(created)
      pushAudit(
        created.id,
        'ACCESS_CODE_CREATED',
        'Access code created',
        'A new access code was generated.',
        'admin',
        { id: 11, fullName: 'Ava Admin' },
      )
      return HttpResponse.json(created, { status: 201 })
    }),
    http.delete(`${API_BASE_URL}/preview/:reservationId`, ({ params }) => {
      const reservationId = String(params.reservationId ?? '').trim()
      if (reservationId) {
        delete mockPreviewReservations[reservationId]
      }
      return HttpResponse.text('', { status: 204 })
    }),
    http.post(API_BASE_URL, async ({ request }) => {
      const payload = (await request.json()) as {
        role?: AccessCodeRole
        usesLimit?: number | null
        expiresAt?: string | null
      }
      if (!payload.role) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_ROLE_INVALID', message: 'Invalid role selection.' },
            requestId: 'req-test',
          },
          { status: 400 },
        )
      }
      if (payload.usesLimit != null && payload.usesLimit < 1) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_LIMIT_INVALID',
              message: 'Usage limit must be at least 1.',
            },
            requestId: 'req-test',
          },
          { status: 422 },
        )
      }
      if (payload.expiresAt != null && !isFutureIso(payload.expiresAt)) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_EXPIRY_INVALID',
              message: 'Expiry date must be in the future.',
            },
            requestId: 'req-test',
          },
          { status: 400 },
        )
      }

      const createdAt = nowIso()
      const roleToken =
        payload.role === 'faculty' ? 'FAC' : payload.role === 'department_head' ? 'DH' : 'STU'
      const created: MockCode = {
        id: nextCodeId++,
        code: `UCLM-${roleToken}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
        role: payload.role,
        status: 'active',
        usesCurrent: 0,
        usesLimit: payload.usesLimit ?? null,
        expiresAt: payload.expiresAt ?? null,
        createdAt,
        updatedAt: createdAt,
        archivedAt: null,
        restoreUntil: null,
        version: 1,
        createdBy: { id: 11, fullName: 'Ava Admin' },
        updatedBy: { id: 11, fullName: 'Ava Admin' },
      }
      mockCodes.unshift(created)
      pushAudit(
        created.id,
        'ACCESS_CODE_CREATED',
        'Access code created',
        'A new access code was generated.',
        'admin',
        { id: 11, fullName: 'Ava Admin' },
      )
      return HttpResponse.json(created, { status: 201 })
    }),
    http.get(`${API_BASE_URL}/:accessCodeId`, ({ params }) => {
      const id = Number(params.accessCodeId)
      const code = findCode(id)
      if (!code) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_NOT_FOUND', message: 'Access code not found.' },
            requestId: 'req-test',
          },
          { status: 404 },
        )
      }
      return HttpResponse.json(code, { status: 200 })
    }),
    http.patch(`${API_BASE_URL}/:accessCodeId`, async ({ params, request }) => {
      const id = Number(params.accessCodeId)
      const payload = (await request.json()) as {
        version?: number
        usesLimit?: number | null
        expiresAt?: string | null
      }
      const code = findCode(id)
      if (!code) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_NOT_FOUND', message: 'Access code not found.' },
            requestId: 'req-test',
          },
          { status: 404 },
        )
      }
      if (code.version !== payload.version) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_VERSION_CONFLICT',
              message:
                'This access code was updated by another admin. Please refresh and try again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      if (code.status !== 'active' || code.archivedAt != null) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_TERMINAL',
              message: 'Only active access codes can be modified.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      if (payload.usesLimit != null && payload.usesLimit < 1) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_LIMIT_INVALID',
              message: 'Usage limit must be at least 1.',
            },
            requestId: 'req-test',
          },
          { status: 422 },
        )
      }
      if (payload.usesLimit != null && payload.usesLimit < code.usesCurrent) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_LIMIT_INVALID', message: 'Usage limit is invalid.' },
            requestId: 'req-test',
          },
          { status: 400 },
        )
      }
      if (
        payload.expiresAt !== undefined &&
        payload.expiresAt != null &&
        !isFutureIso(payload.expiresAt)
      ) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_EXPIRY_INVALID',
              message: 'Expiry date must be in the future.',
            },
            requestId: 'req-test',
          },
          { status: 400 },
        )
      }

      code.usesLimit = payload.usesLimit !== undefined ? payload.usesLimit : code.usesLimit
      code.expiresAt = payload.expiresAt !== undefined ? payload.expiresAt : code.expiresAt
      code.updatedAt = nowIso()
      code.updatedBy = { id: 12, fullName: 'Noah Admin' }
      code.version += 1
      pushAudit(
        code.id,
        'ACCESS_CODE_UPDATED',
        'Access code updated',
        'Access code configuration was updated.',
        'admin',
        { id: 12, fullName: 'Noah Admin' },
      )
      return HttpResponse.json(code, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/:accessCodeId/revoke`, async ({ params, request }) => {
      const id = Number(params.accessCodeId)
      const payload = (await request.json()) as {
        version?: number
        confirmationPhrase?: string
      }
      const code = findCode(id)
      if (!code) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_NOT_FOUND', message: 'Access code not found.' },
            requestId: 'req-test',
          },
          { status: 404 },
        )
      }
      if (payload.confirmationPhrase !== REVOKE_CONFIRMATION_PHRASE) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_REVOKE_CONFIRMATION_INVALID',
              message: 'Confirmation phrase is invalid.',
            },
            requestId: 'req-test',
          },
          { status: 422 },
        )
      }
      if (code.version !== payload.version) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_VERSION_CONFLICT',
              message:
                'This access code was updated by another admin. Please refresh and try again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      code.status = 'revoked'
      code.updatedAt = nowIso()
      code.updatedBy = { id: 12, fullName: 'Noah Admin' }
      code.version += 1
      pushAudit(
        code.id,
        'ACCESS_CODE_REVOKED',
        'Access code revoked',
        'The access code was revoked and is no longer redeemable.',
        'admin',
        { id: 12, fullName: 'Noah Admin' },
      )
      return HttpResponse.json(code, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/:accessCodeId/archive`, async ({ params, request }) => {
      const id = Number(params.accessCodeId)
      const payload = (await request.json()) as {
        version?: number
        confirmationPhrase?: string
      }
      const code = findCode(id)
      if (!code) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_NOT_FOUND', message: 'Access code not found.' },
            requestId: 'req-test',
          },
          { status: 404 },
        )
      }
      if (payload.confirmationPhrase !== ARCHIVE_CONFIRMATION_PHRASE) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_ARCHIVE_CONFIRMATION_INVALID',
              message: 'Confirmation phrase is invalid.',
            },
            requestId: 'req-test',
          },
          { status: 422 },
        )
      }
      if (code.version !== payload.version) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_VERSION_CONFLICT',
              message:
                'This access code was updated by another admin. Please refresh and try again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      if (code.status === 'active' || code.archivedAt != null) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_NOT_TERMINAL',
              message: 'Only terminal codes can be archived.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      code.archivedAt = nowIso()
      code.restoreUntil = withDaysFromNow(7)
      code.version += 1
      pushAudit(
        code.id,
        'ACCESS_CODE_ARCHIVED',
        'Access code archived',
        'The terminal access code was archived.',
        'admin',
        { id: 12, fullName: 'Noah Admin' },
      )
      return HttpResponse.text('', { status: 204 })
    }),
    http.post(`${API_BASE_URL}/:accessCodeId/restore`, async ({ params, request }) => {
      const id = Number(params.accessCodeId)
      const payload = (await request.json()) as { version?: number }
      const code = findCode(id)
      if (!code) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_NOT_FOUND', message: 'Access code not found.' },
            requestId: 'req-test',
          },
          { status: 404 },
        )
      }
      if (code.version !== payload.version) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_VERSION_CONFLICT',
              message:
                'This access code was updated by another admin. Please refresh and try again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      if (code.archivedAt == null) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_NOT_ARCHIVED',
              message: 'Only archived codes can be restored.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      if (code.restoreUntil && new Date(code.restoreUntil).getTime() < Date.now()) {
        mockCodes = mockCodes.filter((item) => item.id !== code.id)
        delete mockAuditEntriesByCode[code.id]
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_NOT_FOUND', message: 'Access code not found.' },
            requestId: 'req-test',
          },
          { status: 404 },
        )
      }
      code.archivedAt = null
      code.restoreUntil = null
      code.version += 1
      code.updatedAt = nowIso()
      pushAudit(
        code.id,
        'ACCESS_CODE_RESTORED',
        'Access code restored',
        'The archived access code was restored.',
        'admin',
        { id: 12, fullName: 'Noah Admin' },
      )
      return HttpResponse.json(code, { status: 200 })
    }),
    http.post(`${API_BASE_URL}/:accessCodeId/reactivate`, async ({ params, request }) => {
      const id = Number(params.accessCodeId)
      const payload = (await request.json()) as { version?: number }
      const code = findCode(id)
      if (!code) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_NOT_FOUND', message: 'Access code not found.' },
            requestId: 'req-test',
          },
          { status: 404 },
        )
      }
      if (code.version !== payload.version) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_VERSION_CONFLICT',
              message:
                'This access code was updated by another admin. Please refresh and try again.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      const expired = code.expiresAt != null && !isFutureIso(code.expiresAt)
      const exhausted = code.usesLimit != null && code.usesCurrent >= code.usesLimit
      if (expired || exhausted) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_REACTIVATE_NOT_ELIGIBLE',
              message:
                'This access code cannot be reactivated because it is already expired or has reached its usage limit. Generate a new access code instead.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      if (code.status !== 'revoked' && code.archivedAt == null) {
        return HttpResponse.json(
          {
            error: {
              code: 'ACCESS_CODE_NOT_REACTIVATABLE',
              message: 'Only revoked or archived access codes can be reactivated.',
            },
            requestId: 'req-test',
          },
          { status: 409 },
        )
      }
      code.status = 'active'
      code.archivedAt = null
      code.restoreUntil = null
      code.updatedAt = nowIso()
      code.updatedBy = { id: 12, fullName: 'Noah Admin' }
      code.version += 1
      pushAudit(
        code.id,
        'ACCESS_CODE_REACTIVATED',
        'Access code reactivated',
        'The access code was reactivated and is redeemable again.',
        'admin',
        { id: 12, fullName: 'Noah Admin' },
      )
      return HttpResponse.json(code, { status: 200 })
    }),
    http.get(`${API_BASE_URL}/:accessCodeId/audit-log`, ({ params, request }) => {
      const id = Number(params.accessCodeId)
      const code = findCode(id)
      if (!code) {
        return HttpResponse.json(
          {
            error: { code: 'ACCESS_CODE_NOT_FOUND', message: 'Access code not found.' },
            requestId: 'req-test',
          },
          { status: 404 },
        )
      }

      const url = new URL(request.url)
      const page = Math.max(1, Number(url.searchParams.get('page') ?? '1'))
      const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get('pageSize') ?? '50')))
      const entries = mockAuditEntriesByCode[id] ?? []
      const totalItems = entries.length
      const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize)
      const offset = (page - 1) * pageSize
      const data = entries.slice(offset, offset + pageSize)

      return HttpResponse.json(
        {
          data,
          pagination: {
            page,
            pageSize,
            totalItems,
            totalPages,
          },
        },
        { status: 200 },
      )
    }),
  ]
}

resetUniversityAdminAccessCodesState()
