import type * as RDF from '@rdfjs/types';
import {QueryEngine} from '@comunica/query-sparql-file';
import {AlgebraFactory} from '@comunica/utils-algebra';
import {DataFactory} from 'rdf-data-factory';
import {RdfStore} from 'rdf-stores';
import type {ParsedSGV} from '../sgv/treeStructure/ParsedSGV';
import type {SaveCondition} from '../sgv/treeStructure/SaveCondition';
import type {RootedCanonicalCollection} from '../sgv/treeStructure/StructuredCollection';
import {storeToPatterns} from '../helpers/Helpers';

const AF = new AlgebraFactory();
const DF = new DataFactory();

export interface ResourceChange {
    removals: RdfStore;
    additions: RdfStore;
}

export abstract class BaseOperationHandler {
    public constructor(protected engine: QueryEngine, protected parsedSgv: ParsedSGV) {
    }

    /**
     * Executes the operation, relocating the altered resource when its collection requires so.
     * @param dryRun - whether to only compute the result, without altering any document
     * @returns the URIs of the resulting resources
     */
    public abstract handleOperation(dryRun: boolean): Promise<string[]>;

    /**
     * Finds the collection that currently stores a resource.
     * @param resource - the URI of the stored resource
     * @returns the collection containing the resource
     */
    protected getContainingCollection(resource: RDF.NamedNode): RootedCanonicalCollection {
        const containingCollection = this.parsedSgv.collections
            .find(collection => resource.value.startsWith(collection.uri.value));
        if (!containingCollection) {
            throw new Error(`No collection contains ${resource.value}`);
        }
        return containingCollection;
    }

    /**
     * Finds the collection that wants to store a resource, given all collections whose description matches it.
     * @param resourceStore - the description of the resource
     * @param resource - the URI of the resource within the store
     * @returns the collection that should store the resource
     */
    protected async getPreferredCollection(
        resourceStore: RdfStore,
        resource: RDF.NamedNode,
    ): Promise<RootedCanonicalCollection> {
        const matches: { collection: RootedCanonicalCollection; saveCondition: SaveCondition }[] = [];
        for (const collection of this.parsedSgv.collections) {
            for (const saveCondition of collection.saveConditions) {
                const {resourceDescription} = saveCondition.updateCondition;
                if (await resourceDescription.resourceMatchesDescription(resourceStore, resource)) {
                    matches.push({collection, saveCondition});
                }
            }
        }
        if (matches.length === 0) {
            // TODO: you should ask for a new SGV collection?
            throw new Error('No matching shape found, cannot update resource!');
        }

        const competitors = [...new Set(matches.map(({collection}) => collection))];
        for (const {collection, saveCondition} of matches) {
            if (await saveCondition.wantsGivenCompetitors(competitors, resourceStore, resource)) {
                return collection;
            }
        }
        throw new Error('No matching collection wants to store the resource!');
    }

    /**
     * Computes the URI a collection assigns to a resource.
     * @param collection - the collection that will store the resource
     * @param resourceStore - the description of the resource
     * @returns the URI of the resource within the collection
     */
    protected async getUriInCollection(collection: RootedCanonicalCollection, resourceStore: RdfStore): Promise<RDF.NamedNode> {
        return DF.namedNode(await collection.groupStrategy.getResourceURI(resourceStore));
    }

    /**
     * Applies a change to the document of a resource using a single request.
     * @param resource - the URI of a resource in the document
     * @param change - the quads to remove and add
     */
    protected async updateDocument(resource: RDF.NamedNode, change: Partial<ResourceChange>): Promise<void> {
        // Creating a document fails when a deletion is present, even if that deletion is empty.
        const removals = change.removals?.size ? storeToPatterns(change.removals) : undefined;
        const additions = change.additions?.size ? storeToPatterns(change.additions) : undefined;
        if (!removals && !additions) {
            return;
        }
        await this.engine.invalidateHttpCache();
        await this.engine.queryVoid(AF.createDeleteInsert(removals, additions), {sources: [resource.value]});
    }
}
