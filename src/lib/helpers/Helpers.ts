import type * as RDF from '@rdfjs/types';
import {QueryEngine} from '@comunica/query-sparql-file';
import {DataFactory} from 'rdf-data-factory';
import {RdfStore} from 'rdf-stores';

const DF = new DataFactory();

export function getOne(sgv: RdfStore, subject?: RDF.Quad_Object, predicate?: RDF.Quad_Predicate, object?: RDF.Quad_Subject): RDF.Quad {
    const quads = sgv.getQuads(subject, predicate, object);
    if (quads.length !== 1) {
        throw new Error(`Expected one quad, got ${quads.length}`);
    }
    return quads[0];
}

/**
 * Dereferences documents, bypassing the HTTP cache.
 * @param engine - the engine used to dereference
 * @param documents - the URLs of the documents
 * @returns a store containing the quads of all documents
 */
export async function documentsToStore(engine: QueryEngine, documents: string[]): Promise<RdfStore> {
    if (documents.length === 0) {
        return RdfStore.createDefault();
    }
    await engine.invalidateHttpCache();
    const quads = await engine.queryQuads('CONSTRUCT WHERE { ?s ?p ?o }', {sources: documents});
    return storeFromQuads(await quads.toArray());
}

/**
 * Selects all quads that are reachable from a resource.
 * @param store - the store to select quads from
 * @param focusResource - the resource to start from
 * @returns a new store containing only the reachable quads
 */
export function getPrunedStore(store: RdfStore, focusResource: RDF.Term): RdfStore {
    const resourceStore = storeFromQuads(store.getQuads(focusResource));
    let previousSize = 0;
    while (previousSize !== resourceStore.size) {
        previousSize = resourceStore.size;
        for (const {object} of resourceStore.getQuads()) {
            resourceStore.addQuads(store.getQuads(object));
        }
    }
    return resourceStore;
}

/**
 * Finds a resource that no other resource refers to.
 * @param store - the store to search
 * @returns the URI of the root resource, or undefined when there is none
 */
export function getRootResource(store: RdfStore): RDF.NamedNode | undefined {
    return store.getDistinctTerms(['subject'])
        .map(([subject]) => subject)
        .filter(subject => subject.termType === 'NamedNode')
        .find(root => store.getQuads(null, null, root).every(({subject}) => subject.equals(root)));
}

export function storeFromQuads(quads: Iterable<RDF.BaseQuad>): RdfStore {
    const store = RdfStore.createDefault();
    store.addQuads(quads as Iterable<RDF.Quad>);
    return store;
}

export function storeUnion(store1: RdfStore, store2: RdfStore): RdfStore {
    return storeFromQuads([...store1.getQuads(), ...store2.getQuads()]);
}

export function storeMinus(store1: RdfStore, store2: RdfStore): RdfStore {
    const store = storeFromQuads(store1.getQuads());
    for (const quad of store2.getQuads()) {
        store.removeQuad(quad);
    }
    return store;
}

/**
 * Renames a resource.
 * @param store - the store describing the resource
 * @param from - the current URI of the resource
 * @param to - the new URI of the resource
 * @returns a new store in which the resource is renamed
 */
export function translateStore(store: RdfStore, from: RDF.NamedNode, to: RDF.NamedNode): RdfStore {
    return storeFromQuads(store.getQuads().map(({subject, predicate, object}) => DF.quad(
        subject.equals(from) ? to : subject,
        predicate,
        object.equals(from) ? to : object,
    )));
}
