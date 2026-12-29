import {QueryEngine} from '@comunica/query-sparql-file';
import {Algebra, algebraUtils} from '@comunica/utils-algebra';
import {DataFactory} from 'rdf-data-factory';

/**
 * Base IRI of parsed queries, hence `<>` identifies a resource that does not have a URI yet.
 */
export const newResource = new DataFactory().namedNode('file:///8ea79435-ffe1-4357-9010-0970114970ad');

/**
 * Parses an update query that consists of a single operation.
 * @param engine - the engine used to parse the query
 * @param query - the SPARQL update query
 * @returns the algebra of the operation
 */
export async function parseOperation(engine: QueryEngine, query: string): Promise<Algebra.DeleteInsert> {
    const {data: operation} = await engine.explain(query, {sources: [], baseIRI: newResource.value}, 'parsed');
    if (!algebraUtils.isKnownOperation(operation, Algebra.Types.DELETE_INSERT)) {
        throw new Error('Only updates with a single INSERT and/or DELETE are supported, please browse using the triple browser below.');
    }
    return operation;
}
