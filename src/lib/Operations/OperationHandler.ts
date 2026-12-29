import type * as RDF from '@rdfjs/types';
import {QueryEngine} from '@comunica/query-sparql-file';
import {type Algebra, AlgebraFactory} from '@comunica/utils-algebra';
import {ldp} from '@tpluscode/rdf-ns-builders';
import {DataFactory} from 'rdf-data-factory';
import {RdfStore} from 'rdf-stores';
import type {ParsedSGV} from '../sgv/treeStructure/ParsedSGV';
import type {SaveCondition} from '../sgv/treeStructure/SaveCondition';
import type {RootedCanonicalCollection} from '../sgv/treeStructure/StructuredCollection';
import {
    documentsToStore,
    getPrunedStore,
    getRootResource,
    storeFromQuads,
    storeMinus,
    storeUnion,
    translateStore,
} from '../helpers/Helpers';
import {newResource} from './OperationParser';

const AF = new AlgebraFactory();
const DF = new DataFactory();

interface ResourceChange {
    removals: RdfStore;
    additions: RdfStore;
}

/**
 * Executes updates that alter a single resource, while following the storage guidance of a pod.
 */
export class OperationHandler {
    public constructor(private engine: QueryEngine, private parsedSgv: ParsedSGV) {
    }

    /**
     * Executes an update, storing the resulting resource in the collection that should contain it.
     * @param operation - the update to execute
     * @param dryRun - whether to only compute the result, without altering any document
     * @returns the URI of the resulting resource, or undefined when no resource remains
     */
    public async handleOperation(operation: Algebra.DeleteInsert, dryRun: boolean): Promise<string | undefined> {
        const potentialChange = await this.computeChange(
            operation,
            operation.where ? await this.getAllPosts() : RdfStore.createDefault(),
        );
        const resource = this.findAlteredResource(operation, potentialChange);
        if (!resource) {
            return undefined;
        }

        const isNew = resource.equals(newResource);
        const original = isNew ?
            RdfStore.createDefault() :
            getPrunedStore(await documentsToStore(this.engine, [resource.value]), resource);
        const change = isNew ? potentialChange : await this.computeChange(operation, original);
        const updated = storeUnion(storeMinus(original, change.removals), change.additions);

        const destination = updated.size === 0 ? undefined : await this.getDestination(updated, resource);
        if (!dryRun) {
            if (destination?.equals(resource)) {
                await this.updateDocument(resource, change);
            } else {
                await Promise.all([
                    this.updateDocument(resource, {removals: original}),
                    destination && this.updateDocument(destination, {
                        additions: translateStore(updated, resource, destination),
                    }),
                ]);
            }
        }
        return destination?.value;
    }

    /**
     * Finds the resource that an update alters, assuming that an update alters a single resource.
     * @param operation - the update
     * @param change - the quads the update removes and adds
     * @returns the URI of the altered resource, or undefined when nothing changes
     */
    private findAlteredResource(
        {delete: removals = [], insert: additions = [], where}: Algebra.DeleteInsert,
        change: ResourceChange,
    ): RDF.NamedNode | undefined {
        const changedQuads = storeUnion(change.removals, change.additions);
        if (changedQuads.size === 0) {
            return undefined;
        }
        if (change.additions.getQuads(newResource).length > 0) {
            if (change.removals.size > 0) {
                throw new Error('Cannot create a resource and delete triples in a single update!');
            }
            return newResource;
        }
        const resource = where ?
            getRootResource(changedQuads) :
            [...removals, ...additions].map(({subject}) => subject).find(subject => subject.termType === 'NamedNode');
        if (!resource) {
            throw new Error('Cannot determine what resource the update alters!');
        }
        return resource;
    }

    /**
     * Fetches all documents within the posts collection.
     * @returns a store containing all posts
     */
    private async getAllPosts(): Promise<RdfStore> {
        const postsUri = this.parsedSgv.collections.find(({uri}) => uri.value.includes('posts'))?.uri.value;
        if (!postsUri) {
            throw new Error('The storage guidance does not describe a posts collection');
        }
        const posts = await documentsToStore(this.engine, [postsUri]);
        return postsUri.endsWith('/') ?
            documentsToStore(this.engine, posts.getQuads(null, ldp.contains).map(({object}) => object.value)) :
            posts;
    }

    /**
     * Evaluates what quads an update removes and adds.
     * @param operation - the update to evaluate
     * @param store - the data to evaluate the WHERE clause over
     * @returns the quads to remove and add
     */
    private async computeChange({delete: removals = [], insert: additions = [], where}: Algebra.DeleteInsert, store: RdfStore):
    Promise<ResourceChange> {
        const instantiate = async (template: Algebra.Pattern[]): Promise<RdfStore> => {
            if (!where || template.length === 0) {
                return storeFromQuads(template);
            }
            const quads = await this.engine.queryQuads(AF.createConstruct(where, template), {sources: [store]});
            return storeFromQuads(await quads.toArray());
        };
        return {removals: await instantiate(removals), additions: await instantiate(additions)};
    }

    /**
     * Computes where a resource should be stored after an update.
     * @param updated - the description of the updated resource
     * @param resource - the current URI of the resource
     * @returns the URI the resource should have after the update
     */
    private async getDestination(updated: RdfStore, resource: RDF.NamedNode): Promise<RDF.NamedNode> {
        const collection = resource.equals(newResource) || await this.wantsRelocation(updated, resource) ?
            await this.getPreferredCollection(updated, resource) :
            this.getContainingCollection(resource);
        return DF.namedNode(await collection.groupStrategy.getResourceURI(updated));
    }

    private async wantsRelocation(updated: RdfStore, resource: RDF.NamedNode): Promise<boolean> {
        const relocationVotes = await Promise.all(this.getContainingCollection(resource).saveConditions
            .map(({updateCondition}) => updateCondition.wantsRelocation(updated, resource)));
        return relocationVotes.every(Boolean);
    }

    private getContainingCollection(resource: RDF.NamedNode): RootedCanonicalCollection {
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
    private async getPreferredCollection(resourceStore: RdfStore, resource: RDF.NamedNode):
    Promise<RootedCanonicalCollection> {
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
     * Applies a change to the document of a resource using a single request.
     * @param resource - the URI of a resource in the document
     * @param change - the quads to remove and add
     */
    private async updateDocument(resource: RDF.NamedNode, {removals, additions}: Partial<ResourceChange>): Promise<void> {
        if (!removals?.size && !additions?.size) {
            return;
        }
        await this.engine.updateQuads({
            // Creating a document fails when a deletion is present, even if that deletion is empty.
            quadStreamDelete: removals?.size ? removals.match() : undefined,
            quadStreamInsert: additions?.size ? additions.match() : undefined,
        }, {sources: [resource.value], invalidateCache: true});
    }
}
