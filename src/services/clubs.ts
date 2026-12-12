import { ApiError } from '../lib/errors.js'
import { ClubsRepository } from '../repository/clubs.js'
import { CitiesRepository } from '../repository/areas.js'
import { ClubWritesService, type ClubWriteMeta } from './clubWrites.js'
import type { Club, ClubFilters, CreateClubInput, UpdateClubInput } from '../types/club.js'

const DEFAULT_ADMIN_META: ClubWriteMeta = { actor: 'admin', source: 'admin' }

export class ClubsService {
  private writes: ClubWritesService

  constructor(
    private repo: ClubsRepository,
    private citiesRepo: CitiesRepository,
  ) {
    this.writes = new ClubWritesService(repo)
  }

  async createClub(input: CreateClubInput, meta: ClubWriteMeta = DEFAULT_ADMIN_META): Promise<Club> {
    if (!input.name?.trim()) {
      throw new ApiError('Name is required', { status: 400 })
    }
    if (!input.areaId) {
      throw new ApiError('cityId is required', { status: 400 })
    }
    const city = await this.citiesRepo.getCityById(input.areaId)
    if (!city) throw new ApiError('City not found', { status: 404 })

    return this.writes.createClub(input, meta)
  }

  async updateClub(
    id: string,
    input: UpdateClubInput,
    meta: ClubWriteMeta = DEFAULT_ADMIN_META,
  ): Promise<Club> {
    if (input.areaId) {
      const city = await this.citiesRepo.getCityById(input.areaId)
      if (!city) throw new ApiError('City not found', { status: 404 })
    }
    const club = await this.writes.updateClub(id, input, meta)
    if (!club) throw new ApiError('Club not found', { status: 404 })
    return club
  }

  async deleteClub(id: string): Promise<void> {
    const deleted = await this.repo.deleteClub(id)
    if (!deleted) throw new ApiError('Club not found', { status: 404 })
  }

  async getClubById(id: string): Promise<Club> {
    const club = await this.repo.getClubById(id)
    if (!club) throw new ApiError('Club not found', { status: 404 })
    return club
  }

  /**
   * Resolve a club by slug, optionally scoped to a city slug so that
   * /{city}/{club} cannot resolve a club from another city.
   */
  async getClubBySlug(slug: string, citySlug?: string): Promise<Club> {
    const club = await this.repo.getClubBySlug(slug, citySlug)
    if (!club) throw new ApiError('Club not found', { status: 404 })
    return club
  }

  async getClubs(filters: ClubFilters = {}): Promise<{ clubs: Club[]; total: number }> {
    return this.repo.getClubs(filters)
  }

  async getMatchingClub(opts: {
    neighborhood?: string
    city?: string
    lat?: number
    lng?: number
  }): Promise<Club | null> {
    return this.repo.getMatchingClub(opts)
  }

  getWrites(): ClubWritesService {
    return this.writes
  }
}
