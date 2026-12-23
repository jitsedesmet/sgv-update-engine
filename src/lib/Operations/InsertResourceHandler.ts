import type * as RDF from '@rdfjs/types';
import {QueryEngine} from '@comunica/query-sparql-file';
import {RdfStore} from 'rdf-stores';
import type {ParsedSGV} from '../sgv/treeStructure/ParsedSGV';
import {translateStore} from '../helpers/Helpers';
import {BaseOperationHandler} from './BaseOperationHandler';

/**
 * Inserts a new resource into the collection that prefers it.
 */
export class InsertResourceHandler extends BaseOperationHandler {
    public constructor(
        engine: QueryEngine,
        parsedSgv: ParsedSGV,
        private resourceStore: RdfStore,
        private placeholder: RDF.NamedNode,
    ) {
        super(engine, parsedSgv);
    }

    public override async handleOperation(dryRun: boolean): Promise<string[]> {
        const collection = await this.getPreferredCollection(this.resourceStore, this.placeholder);
        const resource = await this.getUriInCollection(collection, this.resourceStore);
        if (!dryRun) {
            await this.updateDocument(resource, {
                additions: translateStore(this.resourceStore, this.placeholder, resource),
            });
        }
        return [resource.value];
    }
}
