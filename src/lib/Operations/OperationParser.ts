import {QueryEngine} from '@comunica/query-sparql-file';
import {Algebra, algebraUtils} from '@comunica/utils-algebra';
import {toAlgebra} from '@traqula/algebra-sparql-1-2';
import {Parser} from '@traqula/parser-sparql-1-2';
import {DataFactory} from 'rdf-data-factory';
import type {ParsedSGV} from '../sgv/treeStructure/ParsedSGV';
import {storeFromQuads} from '../helpers/Helpers';
import {BaseOperationHandler} from './BaseOperationHandler';
import {EditResourceHandler} from './EditResourceHandler';
import {InsertResourceHandler} from './InsertResourceHandler';

const parser = new Parser();

/**
 * Base IRI of parsed queries, hence `<>` identifies a resource that does not have a URI yet.
 */
const newResource = new DataFactory().namedNode('file:///8ea79435-ffe1-4357-9010-0970114970ad');

/**
 * Parses an update query to the handler that can execute it.
 * We assume a query alters a single resource, which is new if and only if it is identified by the base IRI.
 * @param engine - the engine the handler should use
 * @param parsedSgv - the storage guidance the handler should follow
 * @param query - the SPARQL update query
 * @returns the handler of the query
 */
export function parseOperation(engine: QueryEngine, parsedSgv: ParsedSGV, query: string): BaseOperationHandler {
    const baseIRI = newResource.value;
    const parsedQuery = parser.parse(query, {baseIRI});
    if (parsedQuery.type !== 'update') {
        throw new Error('Not an update query, please browse using the triple browser below.');
    }

    const operation = toAlgebra(parsedQuery, {baseIRI, quads: true, blankToVariable: true});
    if (!algebraUtils.isKnownOperation(operation, Algebra.Types.DELETE_INSERT)) {
        throw new Error('Only queries with a single INSERT and/or DELETE operation are supported.');
    }
    const {delete: removals, insert: additions = [], where} = operation;
    if (!removals && !where && additions.some(({subject}) => subject.equals(newResource))) {
        return new InsertResourceHandler(engine, parsedSgv, storeFromQuads(additions), newResource);
    }
    return new EditResourceHandler(engine, parsedSgv, operation);
}
