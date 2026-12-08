<?php
declare(strict_types=1);
use NFePHP\NFe\Tools;
use NFePHP\Common\Certificate;
use NFePHP\DA\NFe\DanfeSimples;
require __DIR__.'/vendor/autoload.php';
function xmlDocument(string $raw): DOMXPath {
    if (stripos($raw,'<!DOCTYPE') !== false) throw new RuntimeException();
    $doc=new DOMDocument();
    if (!$doc->loadXML($raw, LIBXML_NONET)) throw new RuntimeException();
    return new DOMXPath($doc);
}
function field(DOMXPath $x,string $root,string $name):string {
    return $x->evaluate("string(($root/*[local-name()='$name'])[1])");
}
try {
    $req=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
    if($req['op']==='preflight'){
        if(!class_exists(Tools::class) || !extension_loaded('soap') || !extension_loaded('dom')) throw new RuntimeException();
        Certificate::readPfx(base64_decode(getenv('SEFAZ_PFX_BASE64'),true),getenv('SEFAZ_PFX_PASSWORD'));
        echo 'ready';exit;
    }
    $key=$req['key'];
    $xml=base64_decode($req['xml'],true);
    $x=xmlDocument($xml);
    $prot="//*[local-name()='protNFe']/*[local-name()='infProt']";
    if(field($x,$prot,'chNFe')!==$key || !in_array(field($x,$prot,'cStat'),['100','150'],true))throw new RuntimeException();
    if($req['op']==='simplificado'){
        if(field($x,"//*[local-name()='ide']",'tpImp')==='6')throw new RuntimeException('Tipo 2 não suportado');
        echo (new DanfeSimples($xml))->render();exit;
    }
    $issuer=field($x,"//*[local-name()='emit']",'CNPJ');
    $amb=field($x,$prot,'tpAmb');
    if($issuer!==getenv('SEFAZ_CNPJ')||$amb!==getenv('SEFAZ_TPAMB')||substr($key,6,14)!==$issuer)throw new RuntimeException();
    $uf=field($x,"//*[local-name()='enderEmit']",'UF');
    $config=['atualizacao'=>date('Y-m-d H:i:s'),'tpAmb'=>(int)$amb,'razaosocial'=>field($x,"//*[local-name()='emit']",'xNome'),'siglaUF'=>$uf,'cnpj'=>$issuer,'schemes'=>'PL_010_V1.30','versao'=>'4.00','tokenIBPT'=>'','CSC'=>'','CSCid'=>''];
    $tools=new Tools(json_encode($config),Certificate::readPfx(base64_decode(getenv('SEFAZ_PFX_BASE64'),true),getenv('SEFAZ_PFX_PASSWORD')));
    $tools->model('55');
    $current=xmlDocument($tools->sefazConsultaChave($key));
    $root="//*[local-name()='retConsSitNFe']";
    if(field($current,$root,'chNFe')!==$key||field($current,$root,'tpAmb')!==$amb)throw new RuntimeException();
    $type=$req['op']==='cancelar'?'110111':'110110';
    $seq=1;
    foreach($current->query("//*[local-name()='procEventoNFe']") as $event){
        $ev=new DOMDocument();$ev->appendChild($ev->importNode($event,true));$e=new DOMXPath($ev);
        $evroot="//*[local-name()='retEvento']/*[local-name()='infEvento']";
        if(field($e,$evroot,'chNFe')!==$key||field($e,$evroot,'tpEvento')!==$type||field($e,$evroot,'cStat')!=='135')continue;
        $seq=max($seq,(int)field($e,$evroot,'nSeqEvento')+1);
        if($type==='110111'||field($e,"//*[local-name()='detEvento']",'xCorrecao')===$req['texto']){
            echo json_encode(['protocolo'=>field($e,$evroot,'nProt'),'xml'=>$ev->saveXML()]);exit;
        }
    }
    if(!in_array(field($current,$root,'cStat'),['100','150'],true)||$seq>20)throw new RuntimeException();
    $raw=$type==='110111'?$tools->sefazCancela($key,$req['texto'],field($current,$prot,'nProt')):$tools->sefazCCe($key,$req['texto'],$seq);
    $ret=xmlDocument($raw);$er="//*[local-name()='retEvento']/*[local-name()='infEvento']";
    if(field($ret,$er,'chNFe')!==$key||field($ret,$er,'tpAmb')!==$amb||field($ret,$er,'tpEvento')!==$type||field($ret,$er,'cStat')!=='135'||(int)field($ret,$er,'nSeqEvento')!==$seq)throw new RuntimeException();
    echo json_encode(['protocolo'=>field($ret,$er,'nProt'),'xml'=>$raw]);
} catch(Throwable $error){exit(1);}
