import type * as RDF from '@rdfjs/types';
import {QueryEngine} from '@comunica/query-sparql-file';
import {type Algebra, AlgebraFactory} from '@comunica/utils-algebra';
import {DataFactory} from 'rdf-data-factory';
import {RdfStore} from 'rdf-stores';

const AF = new AlgebraFactory();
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
    const [first, ...others] = documents;
    if (first === undefined) {
        return RdfStore.createDefault();
    }
    await engine.invalidateHttpCache();
    const quads = await engine.queryQuads('CONSTRUCT WHERE { ?s ?p ?o }', {sources: [first, ...others]});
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
        for (const quad of resourceStore.getQuads()) {
            for (const subjectQuad of store.getQuads(quad.object)) {
                resourceStore.addQuad(subjectQuad);
            }
        }
    }
    return resourceStore;
}

/**
 * Finds the resources that no other resource refers to.
 * @param store - the store to search
 * @returns the URIs of the root resources
 */
export function getRootResources(store: RdfStore): RDF.NamedNode[] {
    const subjects = new Set(store.getQuads()
        .filter(({subject}) => subject.termType === 'NamedNode')
        .map(({subject}) => subject.value));
    return [...subjects]
        .map(uri => DF.namedNode(uri))
        .filter(root => store.getQuads(null, null, root).every(({subject}) => subject.equals(root)));
}

export function storeFromQuads(quads: Iterable<RDF.BaseQuad>): RdfStore {
    const store = RdfStore.createDefault();
    for (const quad of quads) {
        store.addQuad(quad as RDF.Quad);
    }
    return store;
}

export function storeToPatterns(store: RdfStore): Algebra.Pattern[] {
    return store.getQuads()
        .map(({subject, predicate, object, graph}) => AF.createPattern(subject, predicate, object, graph));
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
