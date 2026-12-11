import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  analyzeSapUi5Directory,
  renderInventoryMarkdown,
} from '../src/recipes/sapui5-to-rust/analyzer.js';

test('analyzeSapUi5Directory extracts manifest, views, controllers, OData entities, routes, and i18n', () => {
  const dir = join(tmpdir(), `sf-sapui5-test-${Date.now()}`);
  try {
    mkdirSync(join(dir, 'webapp', 'view'), { recursive: true });
    mkdirSync(join(dir, 'webapp', 'controller'), { recursive: true });
    mkdirSync(join(dir, 'webapp', 'i18n'), { recursive: true });
    mkdirSync(join(dir, 'webapp', 'localService', 'mockdata'), { recursive: true });

    writeFileSync(
      join(dir, 'webapp', 'manifest.json'),
      JSON.stringify({
        'sap.app': {
          id: 'acme.orders',
          title: 'Order Management',
          description: 'Manage sales orders',
          dataSources: {
            mainService: {
              uri: '/sap/opu/odata/sap/ZORDERS_SRV/',
              type: 'OData',
              settings: {
                odataVersion: '2.0',
                localUri: 'localService/metadata.xml',
              },
            },
          },
        },
        'sap.ui5': {
          rootView: { viewName: 'acme.orders.view.App' },
          dependencies: {
            minUI5Version: '1.120.0',
            libs: { 'sap.m': {}, 'sap.f': {} },
          },
          routing: {
            routes: [
              { name: 'list', pattern: '', target: 'OrdersList' },
              { name: 'detail', pattern: 'orders/{orderId}', target: 'OrderDetail' },
            ],
          },
        },
      }),
    );

    writeFileSync(
      join(dir, 'webapp', 'view', 'OrdersList.view.xml'),
      `<mvc:View controllerName="acme.orders.controller.OrdersList" xmlns:mvc="sap.ui.core.mvc" xmlns="sap.m">
        <Page title="{i18n>appTitle}">
          <SearchField search=".onSearch" />
          <Table items="{/SalesOrders}">
            <ColumnListItem press=".onSelectOrder">
              <Text text="{CustomerName}" />
            </ColumnListItem>
          </Table>
        </Page>
      </mvc:View>`,
    );

    writeFileSync(
      join(dir, 'webapp', 'controller', 'OrdersList.controller.js'),
      `sap.ui.define(["sap/ui/core/mvc/Controller"], function(Controller) {
        return Controller.extend("acme.orders.controller.OrdersList", {
          onInit: function() {
            this.getOwnerComponent().getRouter().getRoute("list").attachPatternMatched(this._onMatched, this);
          },
          onSearch: function(oEvent) {},
          onSelectOrder: function(oEvent) {
            this.getOwnerComponent().getRouter().navTo("detail", { orderId: "1" });
          }
        });
      });`,
    );

    writeFileSync(
      join(dir, 'webapp', 'i18n', 'i18n.properties'),
      'appTitle=Sales Orders\nsearchPlaceholder=Search...\n',
    );
    writeFileSync(
      join(dir, 'webapp', 'i18n', 'i18n_de.properties'),
      'appTitle=Kundenauftraege\n',
    );

    writeFileSync(
      join(dir, 'webapp', 'localService', 'metadata.xml'),
      `<edmx:Edmx xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx">
        <Schema xmlns="http://schemas.microsoft.com/ado/2008/09/edm">
          <EntityType Name="SalesOrder">
            <Key><PropertyRef Name="OrderId" /></Key>
            <Property Name="OrderId" Type="Edm.String" Nullable="false" />
            <Property Name="CustomerName" Type="Edm.String" Nullable="true" />
            <Property Name="NetAmount" Type="Edm.Decimal" />
          </EntityType>
        </Schema>
      </edmx:Edmx>`,
    );

    writeFileSync(
      join(dir, 'webapp', 'localService', 'mockdata', 'SalesOrders.json'),
      JSON.stringify([{ OrderId: '1001', CustomerName: 'Globex', NetAmount: '420.00' }]),
    );

    const inv = analyzeSapUi5Directory(dir);
    assert.equal(inv.appId, 'acme.orders');
    assert.equal(inv.title, 'Order Management');
    assert.equal(inv.ui5Version, '1.120.0');
    assert.deepEqual(inv.ui5Libs, ['sap.m', 'sap.f']);
    assert.equal(inv.routes.length, 2);
    assert.equal(inv.dataSources.length, 1);
    assert.equal(inv.views.length, 1);
    assert.ok(inv.views[0].controls.includes('Table'));
    assert.ok(inv.views[0].eventHandlers.includes('onSearch'));
    assert.equal(inv.controllers.length, 1);
    assert.equal(inv.controllers[0].usesRouter, true);
    assert.equal(inv.entities.length, 1);
    assert.equal(inv.entities[0].name, 'SalesOrder');
    assert.deepEqual(inv.entities[0].keys, ['OrderId']);
    assert.equal(inv.i18nKeyCount, 2);
    assert.ok(inv.i18nLocales.includes('de'));
    assert.equal(inv.mockDataFiles.length, 1);

    const md = renderInventoryMarkdown(inv);
    assert.match(md, /Order Management/);
    assert.match(md, /SalesOrder/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('analyzeSapUi5Directory resolves {{i18nKey}} placeholders in manifest title and description', () => {
  const dir = join(tmpdir(), `sf-sapui5-i18n-${Date.now()}`);
  try {
    mkdirSync(join(dir, 'webapp', 'i18n'), { recursive: true });
    writeFileSync(
      join(dir, 'webapp', 'manifest.json'),
      JSON.stringify({
        'sap.app': {
          id: 'acme.cockpit',
          title: '{{appTitle}}',
          description: '{{appDescription}}',
        },
      }),
    );
    writeFileSync(
      join(dir, 'webapp', 'i18n', 'i18n.properties'),
      'appTitle=Procurement Cockpit\nappDescription=Manage requisitions and approvals\n',
    );
    const inv = analyzeSapUi5Directory(dir);
    assert.equal(inv.title, 'Procurement Cockpit');
    assert.equal(inv.description, 'Manage requisitions and approvals');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
