import type * as RDF from '@rdfjs/types';
import {QueryEngine} from '@comunica/query-sparql-file';
import {type Algebra, AlgebraFactory} from '@comunica/utils-algebra';
import {RdfStore} from 'rdf-stores';
import type {ParsedSGV} from '../sgv/treeStructure/ParsedSGV';
import {
    documentsToStore,
    getPrunedStore,
    getRootResources,
    storeFromQuads,
    storeMinus,
    storeUnion,
    translateStore,
} from '../helpers/Helpers';
import {BaseOperationHandler, type ResourceChange} from './BaseOperationHandler';

const AF = new AlgebraFactory();

/**
 * Edits a single existing resource, moving it when the result belongs elsewhere.
 */
export class EditResourceHandler extends BaseOperationHandler {
    public constructor(engine: QueryEngine, parsedSgv: ParsedSGV, private operation: Algebra.DeleteInsert) {
        super(engine, parsedSgv);
    }

    public override async handleOperation(dryRun: boolean): Promise<string[]> {
        const resource = await this.findEditedResource();
        if (!resource) {
            return [];
        }
        const original = getPrunedStore(await documentsToStore(this.engine, [resource.value]), resource);
        const {removals, additions} = await this.computeChange(original);
        const updated = storeUnion(storeMinus(original, removals), additions);
        if (updated.size === 0) {
            if (!dryRun) {
                await this.updateDocument(resource, {removals: original});
            }
            return [];
        }

        const destination = await this.getDestination(updated, resource);
        if (!dryRun) {
            if (destination.equals(resource)) {
                await this.updateDocument(resource, {removals, additions});
            } else {
                await Promise.all([
                    this.updateDocument(resource, {removals: original}),
                    this.updateDocument(destination, {additions: translateStore(updated, resource, destination)}),
                ]);
            }
        }
        return [destination.value];
    }

    /**
     * Finds the resource altered by the operation. Assumes an operation alters only a single resource.
     * @returns the URI of the altered resource, or undefined when nothing changes
     */
    private async findEditedResource(): Promise<RDF.NamedNode | undefined> {
        const {removals, additions} = await this.computeChange(
            this.operation.where ? await this.getAllPosts() : RdfStore.createDefault(),
        );
        return getRootResources(storeUnion(removals, additions))[0];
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
        if (!postsUri.endsWith('/')) {
            return documentsToStore(this.engine, [postsUri]);
        }
        const documents: string[] = [];
        for await (const binding of await this.engine.queryBindings(
            'SELECT ?document WHERE { ?container <http://www.w3.org/ns/ldp#contains> ?document }',
            {sources: [postsUri]},
        )) {
            documents.push(binding.get('document')!.value);
        }
        return documentsToStore(this.engine, documents);
    }

    /**
     * Evaluates what quads the operation removes and adds.
     * @param store - the data to evaluate the WHERE clause over
     * @returns the quads to remove and add
     */
    private async computeChange(store: RdfStore): Promise<ResourceChange> {
        return {
            removals: await this.instantiateTemplate(this.operation.delete ?? [], store),
            additions: await this.instantiateTemplate(this.operation.insert ?? [], store),
        };
    }

    private async instantiateTemplate(template: Algebra.Pattern[], store: RdfStore): Promise<RdfStore> {
        if (!this.operation.where || template.length === 0) {
            return storeFromQuads(template);
        }
        const quads = await this.engine.queryQuads(
            AF.createConstruct(this.operation.where, template),
            {sources: [store]},
        );
        return storeFromQuads(await quads.toArray());
    }

    /**
     * Computes where a resource should be stored after an edit.
     * @param updated - the description of the edited resource
     * @param resource - the current URI of the resource
     * @returns the URI the resource should have after the edit
     */
    private async getDestination(updated: RdfStore, resource: RDF.NamedNode): Promise<RDF.NamedNode> {
        const currentCollection = this.getContainingCollection(resource);
        const relocationVotes = await Promise.all(currentCollection.saveConditions
            .map(({updateCondition}) => updateCondition.wantsRelocation(updated, resource)));
        const collection = relocationVotes.every(Boolean) ?
            await this.getPreferredCollection(updated, resource) :
            currentCollection;
        return this.getUriInCollection(collection, updated);
    }
}
