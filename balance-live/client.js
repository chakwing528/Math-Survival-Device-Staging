export const host='https://fzupezohhjgspjhgdwcl.supabase.co';
export function connect(admin=false){
    return window.supabase.createClient(host,'sb_publishable_FYYIpCExMZoTc2QiEyrRFw_ji7Ut1-I',{
        auth:{persistSession:false,autoRefreshToken:admin,detectSessionInUrl:admin,flowType:'implicit'}
    });
}
export async function read(client){
    const {data,error}=await client.from('balance_live').select('revision,active,previous').eq('singleton',true).single();
    if(error)throw error;
    return data;
}
