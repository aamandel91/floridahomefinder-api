import RepliersListings from './repliers/listings.js';
import RepliersMessages from './repliers/messages.js';
import RepliersClients from './repliers/clients.js';
import RepliersFavorites from './repliers/favorites.js';
import RepliersSearches from './repliers/searches.js';
import RepliersEstimate from './repliers/estimate.js';
import RepliersAgents from './repliers/agents.js';
export default class RepliersService {
    listings: RepliersListings;
    messages: RepliersMessages;
    clients: RepliersClients;
    favorites: RepliersFavorites;
    searches: RepliersSearches;
    estimate: RepliersEstimate;
    agents: RepliersAgents;
    constructor(listings: RepliersListings, messages: RepliersMessages, clients: RepliersClients, favorites: RepliersFavorites, searches: RepliersSearches, estimate: RepliersEstimate, agents: RepliersAgents);
}
//# sourceMappingURL=repliers.d.ts.map