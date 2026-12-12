import { ApiError } from '../lib/errors.js'
import { ClubsRepository } from '../repository/clubs.js'
import { CitiesRepository } from '../repository/areas.js'
import type {
  City,
  CityFilters,
  CreateCityInput,
  UpdateCityInput,
} from '../types/area.js'

export class CitiesService {
  constructor(
    private repo: CitiesRepository,
    private clubsRepo?: ClubsRepository,
  ) {}

  async createCity(input: CreateCityInput): Promise<City> {
    if (!input.name?.trim()) {
      throw new ApiError('Name is required', { status: 400 })
    }
    return this.repo.createCity(input)
  }

  async updateCity(id: string, input: UpdateCityInput): Promise<City> {
    const city = await this.repo.updateCity(id, input)
    if (!city) throw new ApiError('City not found', { status: 404 })
    return city
  }

  async deleteCity(id: string): Promise<void> {
    const deleted = await this.repo.deleteCity(id)
    if (!deleted) throw new ApiError('City not found', { status: 404 })
    // Clubs belong to the city — remove them so no club is orphaned.
    await this.clubsRepo?.deleteClubsByCityId(id)
  }

  async getCityById(id: string): Promise<City> {
    const city = await this.repo.getCityById(id)
    if (!city) throw new ApiError('City not found', { status: 404 })
    return city
  }

  async getCityBySlug(slug: string): Promise<City> {
    const city = await this.repo.getCityBySlug(slug)
    if (!city) throw new ApiError('City not found', { status: 404 })
    return city
  }

  async getCities(filters: CityFilters = {}): Promise<{ cities: City[]; total: number }> {
    return this.repo.getCities(filters)
  }
}

/** Legacy alias so existing imports keep working. */
export { CitiesService as AreasService }
